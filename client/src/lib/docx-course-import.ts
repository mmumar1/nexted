import mammoth from "mammoth";
import { getCourseImportImageUrls, type CourseImportPayload } from "@shared/course-import";
import { courseImportPayloadSchema } from "@shared/course-import";
import { youtubeVideoUrlSchema } from "@shared/schema";

export interface CourseImportParseResult {
  course: CourseImportPayload | null;
  errors: string[];
  warnings: string[];
}

const IMAGE_FILE_URL = /^https?:\/\/\S+\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#]\S*)?$/i;

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function escapeMarkdown(value: string) {
  const markdownTokens: string[] = [];
  const withMarkdownTokens = value.replace(
    /\*\*[^*\n]+\*\*|__[^_\n]+__|(?<!\*)\*[^*\n]+\*(?!\*)|(?<!_)_[^_\n]+_(?!_)/g,
    (token) => {
      markdownTokens.push(token);
      return `\u0000${markdownTokens.length - 1}\u0000`;
    },
  );
  return withMarkdownTokens
    .replace(/([\\`*_{}[\]<>])/g, "\\$1")
    .replace(/\u0000(\d+)\u0000/g, (_, index: string) => markdownTokens[Number(index)]);
}

function markdownInline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? "").replace(
      /https?:\/\/[^\s<>]+/g,
      (url) => {
        const trailing = url.match(/[.,!?;:]+$/)?.[0] ?? "";
        const target = trailing ? url.slice(0, -trailing.length) : url;
        return IMAGE_FILE_URL.test(target) ? `![Image](${target})${trailing}` : escapeMarkdown(url);
      },
    );
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return "";

  const element = node as HTMLElement;
  const content = Array.from(element.childNodes, markdownInline).join("");
  switch (element.tagName.toLowerCase()) {
    case "strong":
    case "b":
      return `**${content}**`;
    case "em":
    case "i":
      return `*${content}*`;
    case "code":
      return `\`${content}\``;
    case "a": {
      const href = element.getAttribute("href")?.trim() ?? "";
      if (isHttpUrl(href) && IMAGE_FILE_URL.test(href)) return `![Image](${href})`;
      return isHttpUrl(href) ? `[${content}](${href})` : content;
    }
    case "br":
      return "  \n";
    default:
      return content;
  }
}

function markdownBlock(element: Element): string {
  const tag = element.tagName.toLowerCase();
  if (tag === "ul" || tag === "ol") {
    const items = Array.from(element.children)
      .filter((child) => child.tagName.toLowerCase() === "li")
      .map((child, index) => {
        const prefix = tag === "ol" ? `${index + 1}. ` : "- ";
        return `${prefix}${markdownInline(child)}`;
      });
    return items.join("\n");
  }
  if (/^h[4-6]$/.test(tag)) return `### ${markdownInline(element)}`;
  if (tag === "blockquote") return markdownInline(element).split("\n").map((line) => `> ${line}`).join("\n");
  return markdownInline(element).trim();
}

function elementText(element: Element) {
  return (element.textContent ?? "").replace(/\s+/g, " ").trim();
}

function headingInfo(element: Element): { level: number; text: string } | null {
  const tag = element.tagName.toLowerCase();
  const nativeLevel = /^h[1-3]$/.test(tag) ? Number(tag[1]) : null;
  const text = elementText(element);
  const markdownHeading = text.match(/^\\?(#{1,3})\s+(.+)$/);
  if (markdownHeading) {
    return { level: markdownHeading[1].length, text: markdownHeading[2].trim() };
  }
  return nativeLevel ? { level: nativeLevel, text } : null;
}

function parseLabeledUrl(text: string, label: string) {
  const match = text.match(new RegExp(`^${label}\\s*:\\s*(https?:\\/\\/\\S+)\\s*$`, "i"));
  if (!match) return null;
  return match[1].replace(/[.,!?;:]+$/, "");
}

function validationMessages(error: ReturnType<typeof courseImportPayloadSchema.safeParse>) {
  if (error.success) return [];
  return error.error.issues.map((issue) => {
    if (issue.path[0] === "title") {
      return "Course title must contain between 1 and 200 characters.";
    }
    if (issue.path[0] === "description") {
      return "Course description must contain between 1 and 2,000 characters.";
    }
    if (issue.path[0] === "modules" && issue.code === "too_small") {
      return "Add at least one course module with a lesson.";
    }
    const path = issue.path.length ? `${issue.path.join(".")}: ` : "";
    return `${path}${issue.message}`;
  });
}

export async function parseCourseDocx(file: File): Promise<CourseImportParseResult> {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!file.name.toLowerCase().endsWith(".docx")) {
    return { course: null, errors: ["Upload a Microsoft Word .docx file."], warnings };
  }
  if (file.size === 0 || file.size > 5 * 1024 * 1024) {
    return { course: null, errors: ["The Word file must be smaller than 5 MB and cannot be empty."], warnings };
  }

  let html: string;
  try {
    const result = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
    html = result.value;
    warnings.push(...result.messages.map((message) => message.message));
  } catch {
    return { course: null, errors: ["The file could not be read as a valid .docx document."], warnings };
  }

  const document = new DOMParser().parseFromString(html, "text/html");
  const body = document.body;
  if (body.querySelector("img")) {
    errors.push("Embedded Word images are not supported yet. Add an Image: https://... URL at the required position instead.");
  }

  const elements = Array.from(body.children);
  const titleIndex = elements.findIndex((element) => headingInfo(element)?.level === 1);
  const titleHeading = titleIndex >= 0 ? elements[titleIndex] : null;
  const title = titleHeading ? headingInfo(titleHeading)?.text ?? "" : "";
  if (!title) {
    errors.push("Course title not found. Add it as a Word Heading 1 or a markdown heading such as # Basic Biology.");
  }
  const laterTitleIndex = titleIndex < 0
    ? -1
    : elements.findIndex((element, index) => index > titleIndex && headingInfo(element)?.level === 1);
  if (laterTitleIndex >= 0) {
    errors.push(`Paragraph ${laterTitleIndex + 1}: Found another course title. Use only one Heading 1 or # heading.`);
  }

  const firstModuleIndex = titleIndex < 0
    ? -1
    : elements.findIndex((element, index) => index > titleIndex && headingInfo(element)?.level === 2);
  const descriptionIndex = titleIndex < 0
    ? -1
    : elements.findIndex((element, index) =>
      index > titleIndex
      && (firstModuleIndex < 0 || index < firstModuleIndex)
      && element.tagName.toLowerCase() === "p"
      && /^description\s*:/i.test(elementText(element)),
    );
  const descriptionParagraph = descriptionIndex >= 0 ? elements[descriptionIndex] : null;
  const description = descriptionParagraph
    ? elementText(descriptionParagraph).replace(/^description\s*:\s*/i, "").trim()
    : "";
  if (!description) {
    errors.push("After the course title, add a paragraph starting with Description: and your course description.");
  }

  const modules: CourseImportPayload["modules"] = [];
  let currentModuleIndex: number | null = null;
  let currentLessonIndex: number | null = null;
  const lessonOrders = new Map<number, number>();
  let moduleOrder = 0;
  let descriptionFound = false;
  let activeReveal: { title: string; content: string[] } | null = null;

  for (let paragraphIndex = 0; paragraphIndex < elements.length; paragraphIndex++) {
    const element = elements[paragraphIndex];
    if (paragraphIndex <= titleIndex) continue;
    if (element === descriptionParagraph && !descriptionFound) {
      descriptionFound = true;
      continue;
    }

    const tag = element.tagName.toLowerCase();
    const heading = headingInfo(element);
    const text = heading?.text ?? elementText(element);

    if (activeReveal) {
      if (/^end reveal$/i.test(text)) {
        const revealContent = activeReveal.content.join("\n\n").trim();
        if (!revealContent) {
          errors.push(`Reveal "${activeReveal.title}" is missing its explanation.`);
        } else if (currentLessonIndex !== null) {
          const lesson = modules[currentLessonIndex];
          if (lesson) {
            lesson.contentBlocks ??= [];
            lesson.contentBlocks.push({
              type: "reveal",
              title: activeReveal.title,
              content: revealContent,
            });
          }
        }
        activeReveal = null;
        continue;
      }
      if (heading) {
        errors.push(`Reveal "${activeReveal.title}" is missing an "End reveal" line before the next heading.`);
        activeReveal = null;
      } else {
        const revealBlock = markdownBlock(element);
        if (revealBlock) activeReveal.content.push(revealBlock);
        continue;
      }
    }

    if (heading) {
      if (heading.level === 1) continue;
      if (heading.level === 2) {
        const match = text.match(/^module\s+(\d+)\s*:\s*(.+)$/i);
        if (!match) {
          errors.push(`Paragraph ${paragraphIndex + 1}: Invalid module heading "${text}". Use "Module 1: Module title" as Heading 2 or ## Module 1: Module title.`);
          currentModuleIndex = null;
          currentLessonIndex = null;
          continue;
        }
        moduleOrder += 1;
        if (Number(match[1]) !== moduleOrder) {
          errors.push(`Expected "Module ${moduleOrder}" but found "Module ${match[1]}". Keep module numbering in sequence.`);
        }
        modules.push({
          title: match[2].trim(),
          order: moduleOrder,
          content: "",
          contentBlocks: [],
          videoUrls: [],
          parentIndex: null,
        });
        currentModuleIndex = modules.length - 1;
        currentLessonIndex = null;
        lessonOrders.set(currentModuleIndex, 0);
        continue;
      }

      const match = text.match(/^lesson\s+(\d+)\s*:\s*(.+)$/i);
      if (!match) {
        errors.push(`Paragraph ${paragraphIndex + 1}: Invalid lesson heading "${text}". Use "Lesson 1: Lesson title" as Heading 3 or ### Lesson 1: Lesson title.`);
        currentLessonIndex = null;
        continue;
      }
      if (currentModuleIndex === null) {
        errors.push(`Paragraph ${paragraphIndex + 1}: Lesson "${match[2].trim()}" must appear under a Module heading.`);
        currentLessonIndex = null;
        continue;
      }
      const order = (lessonOrders.get(currentModuleIndex) ?? 0) + 1;
      if (Number(match[1]) !== order) {
        errors.push(`Expected "Lesson ${order}" under "${modules[currentModuleIndex].title}" but found "Lesson ${match[1]}". Keep lesson numbering in sequence.`);
      }
      lessonOrders.set(currentModuleIndex, order);
      modules.push({
        title: match[2].trim(),
        order,
        content: "",
        contentBlocks: [],
        videoUrls: [],
        parentIndex: currentModuleIndex,
      });
      currentLessonIndex = modules.length - 1;
      continue;
    }

    if (/^h[4-6]$/.test(tag) && /^quiz\b/i.test(text)) {
      errors.push("Quizzes are not part of this Word template. Add quizzes separately using the existing quiz importer.");
      continue;
    }

    if (!text && tag !== "ul" && tag !== "ol") continue;
    if (currentLessonIndex === null) {
      if (currentModuleIndex !== null) {
        errors.push(`Paragraph ${paragraphIndex + 1}: Content "${text.slice(0, 60)}" is outside a lesson. Add it beneath a Lesson heading.`);
      }
      continue;
    }

    const objective = text.match(/^Objective:\s*(.*)$/i);
    if (objective) {
      if (!objective[1].trim()) {
        errors.push('Lesson objectives must use "Objective: A measurable learning outcome."');
        continue;
      }
      const lesson = modules[currentLessonIndex];
      lesson.contentBlocks ??= [];
      lesson.contentBlocks.push({ type: "objective", content: objective[1].trim() });
      continue;
    }

    const takeaway = text.match(/^Takeaway:\s*(.*)$/i);
    if (takeaway) {
      if (!takeaway[1].trim()) {
        errors.push('Key takeaways must use "Takeaway: An important idea."');
        continue;
      }
      const lesson = modules[currentLessonIndex];
      lesson.contentBlocks ??= [];
      lesson.contentBlocks.push({ type: "takeaway", content: takeaway[1].trim() });
      continue;
    }

    const source = text.match(/^Source:\s*(.*)$/i);
    if (source) {
      const sourceContent = markdownBlock(element).replace(/^Source:\s*/i, "").trim();
      if (!sourceContent) {
        errors.push('Sources must use "Source: Reference name or URL."');
        continue;
      }
      const lesson = modules[currentLessonIndex];
      lesson.contentBlocks ??= [];
      lesson.contentBlocks.push({ type: "source", content: sourceContent });
      continue;
    }

    const revealStart = text.match(/^Reveal:\s*(.+)$/i);
    if (revealStart) {
      activeReveal = { title: revealStart[1].trim(), content: [] };
      continue;
    }
    if (/^Reveal\s*:/i.test(text)) {
      errors.push("Reveal prompts cannot be empty. Use 'Reveal: Prompt', an explanation, then 'End reveal'.");
      continue;
    }

    if (/^End reveal$/i.test(text)) {
      errors.push('Found "End reveal" without a matching "Reveal: Prompt" line.');
      continue;
    }

    const flashcard = text.match(/^Flashcard:\s*(.+?)\s*=>\s*(.+)$/i);
    if (flashcard) {
      const lesson = modules[currentLessonIndex];
      if (!lesson) continue;
      lesson.contentBlocks ??= [];
      lesson.contentBlocks.push({
        type: "flashcard",
        front: flashcard[1].trim(),
        back: flashcard[2].trim(),
      });
      continue;
    }
    if (/^Flashcard\s*:/i.test(text)) {
      errors.push("Flashcards must use 'Flashcard: Front => Back' on one line.");
      continue;
    }

    const image = text.match(/^Image\s*:\s*(.+)$/i);
    if (image) {
      const [rawImageUrl, rawAlt] = image[1].split(/\s+\|\s+/, 2);
      const imageUrl = rawImageUrl.trim().replace(/[.,!?;:]+$/, "");
      if (!isHttpUrl(imageUrl)) {
        errors.push(`Invalid image URL: ${rawImageUrl}`);
        continue;
      }
      const altText = rawAlt?.trim() || "Image";
      modules[currentLessonIndex].content += `\n\n![${escapeMarkdown(altText)}](${imageUrl})`;
      continue;
    }

    if (/^image\s*:/i.test(text)) {
      errors.push(`Invalid image URL in "${text}". Use Image: https://...`);
      continue;
    }

    const videoUrl = parseLabeledUrl(text, "Video");
    if (videoUrl) {
      if (!youtubeVideoUrlSchema.safeParse(videoUrl).success) {
        errors.push(`Unsupported video URL: ${videoUrl}. Use a YouTube video link.`);
        continue;
      }
      const lesson = modules[currentLessonIndex];
      lesson.videoUrls.push(videoUrl);
      lesson.content += `${lesson.content ? "\n\n" : ""}{{video:${videoUrl}}}`;
      continue;
    }

    if (/^audio\s*:/i.test(text)) {
      errors.push("Audio links are not supported in this importer because lessons do not currently have an audio player.");
      continue;
    }
    if (/^video\s*:/i.test(text)) {
      errors.push(`Invalid video URL in "${text}". Use Video: https://...`);
      continue;
    }

    const block = markdownBlock(element);
    if (block) modules[currentLessonIndex].content += `${modules[currentLessonIndex].content ? "\n\n" : ""}${block}`;
  }

  if (activeReveal) errors.push(`Reveal "${activeReveal.title}" is missing an "End reveal" line.`);

  modules.forEach((module, index) => {
    if (module.parentIndex !== null && !module.content.trim()) {
      errors.push(`Lesson "${module.title}" is missing explanation content.`);
    }
    if (module.videoUrls.length > 5) errors.push(`Lesson "${module.title}" has more than five Video: links.`);
  });

  const candidate = {
    title,
    description,
    modules: modules.map((module) => ({ ...module, videoUrls: [] })),
  };
  const validation = courseImportPayloadSchema.safeParse(candidate);
  errors.push(...validationMessages(validation));
  if (errors.length || !validation.success) return { course: null, errors, warnings };

  const invalidImageUrls = getCourseImportImageUrls(
    validation.data.modules.map((module) => module.content).join("\n"),
  );
  if (invalidImageUrls.length) {
    errors.push("One or more image links are not valid HTTP or HTTPS URLs.");
    return { course: null, errors, warnings };
  }

  return { course: validation.data, errors, warnings };
}
