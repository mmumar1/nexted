export type SchoolAccessIssue =
  | "subscription"
  | "pro"
  | "teacher-seat"
  | "inactive-school"
  | "forbidden"
  | null;

export function getSchoolAccessIssue(error: unknown): SchoolAccessIssue {
  if (!(error instanceof Error)) return null;
  const message = error.message;

  if (/active school subscription is required/i.test(message)) return "subscription";
  if (/active school pro term is required/i.test(message)) return "pro";
  if (/assigned teacher seat is required/i.test(message)) return "teacher-seat";
  if (/school is not currently active/i.test(message)) return "inactive-school";
  if (/^403:/.test(message)) return "forbidden";
  return null;
}

export function getSchoolApiErrorMessage(error: unknown): string {
  if (!(error instanceof Error)) return "Something went wrong. Please try again.";
  const apiError = error.message.match(/^\d{3}:\s*\{"error":"((?:\\.|[^"\\])*)"/);
  let message = error.message;
  if (apiError) {
    try {
      const parsed: unknown = JSON.parse(`"${apiError[1]}"`);
      message = typeof parsed === "string" ? parsed : "";
    } catch {
      message = "";
    }
  }

  if (/^403:/.test(error.message)) {
    const issue = getSchoolAccessIssue(error);
    if (issue === "subscription") return "The school subscription is inactive. Ask a school administrator to renew it.";
    if (issue === "pro") return "An active School Pro term is required for this feature.";
    if (issue === "teacher-seat") return "Ask a school administrator to assign you an active teacher seat.";
    if (issue === "inactive-school") return "This school workspace is inactive. Contact a school administrator.";
    if (/not assigned to this school course/i.test(message)) return "You do not currently have access to this course. Ask your school to assign it to you.";
    return "You do not have permission to access this school information.";
  }

  return apiError
    ? message || "Could not complete the school request."
    : error.message;
}
