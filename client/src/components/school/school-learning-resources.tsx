import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, ClipboardList, Download, FileText, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { QuizMarkdownContent } from "@/components/quiz/quiz-markdown";
import { getSchoolApiErrorMessage } from "@/lib/school-errors";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import type { SchoolClass } from "@shared/school-classes";
import type { SchoolLearningResource } from "@shared/school-resources";

interface EligibleStudent {
  userId: string;
  fullName: string;
}

interface SchoolLearningResourcesProps {
  schoolId: string;
  isStaff: boolean;
  staffAccessReady: boolean;
}

async function encodePdf(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...Array.from(bytes.subarray(offset, offset + chunkSize)));
  }
  return btoa(binary);
}

function formatDueDate(value: string | null): string | null {
  if (!value) return null;
  return new Date(value).toLocaleString();
}

export function SchoolLearningResources({ schoolId, isStaff, staffAccessReady }: SchoolLearningResourcesProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [type, setType] = useState<"material" | "assignment">("material");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [studentIds, setStudentIds] = useState<string[]>([]);
  const [classIds, setClassIds] = useState<string[]>([]);
  const [className, setClassName] = useState("");
  const [academicYear, setAcademicYear] = useState(() => {
    const year = new Date().getFullYear();
    return `${year}/${year + 1}`;
  });
  const [editingClassId, setEditingClassId] = useState("");
  const [rosterStudentIds, setRosterStudentIds] = useState<string[]>([]);

  const resources = useQuery<SchoolLearningResource[]>({
    queryKey: ["/api/schools", schoolId, "learning", "resources"],
    queryFn: () => apiRequest("GET", `/api/schools/${schoolId}/learning/resources`),
    enabled: !!schoolId && (!isStaff || staffAccessReady),
  });
  const students = useQuery<EligibleStudent[]>({
    queryKey: ["/api/schools", schoolId, "learning", "students"],
    queryFn: () => apiRequest("GET", `/api/schools/${schoolId}/learning/students`),
    enabled: !!schoolId && isStaff && staffAccessReady,
  });
  const classes = useQuery<SchoolClass[]>({
    queryKey: ["/api/schools", schoolId, "learning", "classes"],
    queryFn: () => apiRequest("GET", `/api/schools/${schoolId}/learning/classes`),
    enabled: !!schoolId && isStaff && staffAccessReady,
  });

  const createClass = useMutation({
    mutationFn: () => apiRequest("POST", `/api/schools/${schoolId}/learning/classes`, {
      name: className,
      academicYear,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", schoolId, "learning", "classes"] });
      setClassName("");
      toast({ title: "Class created" });
    },
    onError: (error: Error) => toast({ title: "Could not create class", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const saveRoster = useMutation({
    mutationFn: ({ classId, studentIds: selectedStudentIds }: { classId: string; studentIds: string[] }) => apiRequest(
      "PUT",
      `/api/schools/${schoolId}/learning/classes/${classId}/roster`,
      { studentIds: selectedStudentIds },
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", schoolId, "learning", "classes"] });
      setEditingClassId("");
      toast({ title: "Class roster updated" });
    },
    onError: (error: Error) => toast({ title: "Could not update roster", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const setClassStatus = useMutation({
    mutationFn: ({ classId, status }: { classId: string; status: "active" | "archived" }) => apiRequest(
      "PATCH",
      `/api/schools/${schoolId}/learning/classes/${classId}/status`,
      { status },
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", schoolId, "learning", "classes"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", schoolId, "learning", "resources"] });
      toast({ title: "Class status updated" });
    },
    onError: (error: Error) => toast({ title: "Could not update class", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const publish = useMutation({
    mutationFn: async () => {
      const attachment = file ? { name: file.name, contentBase64: await encodePdf(file) } : undefined;
      return apiRequest("POST", `/api/schools/${schoolId}/learning/resources`, {
        type,
        title,
        content,
        dueAt: type === "assignment" && dueAt ? new Date(dueAt).toISOString() : null,
        file: attachment,
        studentIds,
        classIds,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", schoolId, "learning", "resources"] });
      setTitle("");
      setContent("");
      setDueAt("");
      setFile(null);
      setStudentIds([]);
      setClassIds([]);
      toast({ title: type === "assignment" ? "Assignment published" : "Learning material published" });
    },
    onError: (error: Error) => toast({ title: "Could not publish resource", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const setStatus = useMutation({
    mutationFn: ({ resourceId, status }: { resourceId: string; status: "active" | "archived" }) => apiRequest(
      "PATCH",
      `/api/schools/${schoolId}/learning/resources/${resourceId}/status`,
      { status },
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", schoolId, "learning", "resources"] });
      toast({ title: "Resource status updated" });
    },
    onError: (error: Error) => toast({ title: "Could not update resource", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const download = async (resourceId: string) => {
    try {
      const result = await apiRequest(
        "GET",
        `/api/schools/${schoolId}/learning/resources/${resourceId}/download`,
      ) as { url: string; expiresInSeconds: number };
      window.location.assign(result.url);
    } catch (error) {
      toast({
        title: "Could not download PDF",
        description: getSchoolApiErrorMessage(error),
        variant: "destructive",
      });
    }
  };

  const toggleStudent = (studentId: string) => {
    setStudentIds((current) => current.includes(studentId)
      ? current.filter((id) => id !== studentId)
      : [...current, studentId]);
  };
  const toggleClass = (classId: string) => {
    setClassIds((current) => current.includes(classId)
      ? current.filter((id) => id !== classId)
      : [...current, classId]);
  };
  const toggleRosterStudent = (studentId: string) => {
    setRosterStudentIds((current) => current.includes(studentId)
      ? current.filter((id) => id !== studentId)
      : [...current, studentId]);
  };

  if (isStaff && !staffAccessReady) {
    return <p role="status" className="text-sm text-muted-foreground">School access is being checked before loading resources and classes.</p>;
  }

  return (
    <section className="space-y-5">
      <header>
        <h2 className="text-2xl font-bold">School learning resources</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Share notes, PDF materials, and assignments with students who have active seats.
        </p>
      </header>

      <Tabs defaultValue={isStaff ? "classes" : "resources"} className="space-y-4">
        <Card>
          <CardContent className="p-3">
            <TabsList className="h-auto flex-wrap justify-start">
              {isStaff && <TabsTrigger value="classes">Classes</TabsTrigger>}
              {isStaff && <TabsTrigger value="publish">Publish resource</TabsTrigger>}
              <TabsTrigger value="resources">{isStaff ? "Published resources" : "My resources"}</TabsTrigger>
            </TabsList>
          </CardContent>
        </Card>

        {isStaff && (
          <TabsContent value="classes" className="mt-0">
      {isStaff && (
        <Card>
          <CardHeader>
            <CardTitle>School classes</CardTitle>
            <CardDescription>Create classes for an academic year, add eligible students, and target resources to a whole class.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Button type="button" disabled={createClass.isPending || !className.trim() || !/^\d{4}\/\d{4}$/.test(academicYear)} onClick={() => createClass.mutate()}>
              {createClass.isPending ? "Creating…" : "Create class"}
            </Button>
            <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
              <Input aria-label="Class name" placeholder="Class name (e.g. JSS 2)" value={className} maxLength={120} onChange={(event) => setClassName(event.currentTarget.value)} />
              <Input aria-label="Academic year" placeholder="2026/2027" value={academicYear} pattern="\d{4}/\d{4}" onChange={(event) => setAcademicYear(event.currentTarget.value)} />
            </div>
            {classes.isLoading && <p className="text-sm text-muted-foreground">Loading classes…</p>}
            {classes.error && <p role="alert" className="text-sm text-destructive">{getSchoolApiErrorMessage(classes.error)}</p>}
            <div className="space-y-3">
              {classes.data?.map((schoolClass) => (
                <div key={schoolClass.id} className="rounded-md border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium">{schoolClass.name} <span className="text-sm text-muted-foreground">· {schoolClass.academic_year}</span></p>
                      <p className="text-xs text-muted-foreground">{schoolClass.student_ids?.length ?? 0} students · {schoolClass.status}</p>
                    </div>
                    <div className="flex gap-2">
                      <Button type="button" size="sm" variant="outline" onClick={() => {
                        setEditingClassId(editingClassId === schoolClass.id ? "" : schoolClass.id);
                        setRosterStudentIds(schoolClass.student_ids ?? []);
                      }}>
                        {editingClassId === schoolClass.id ? "Close roster" : "Manage roster"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={setClassStatus.isPending}
                        onClick={() => setClassStatus.mutate({
                          classId: schoolClass.id,
                          status: schoolClass.status === "active" ? "archived" : "active",
                        })}
                      >
                        {schoolClass.status === "active" ? "Archive" : "Restore"}
                      </Button>
                    </div>
                  </div>
                  {editingClassId === schoolClass.id && (
                    <div className="mt-3 space-y-3 border-t pt-3">
                      <Button
                        type="button"
                        size="sm"
                        disabled={saveRoster.isPending || students.isLoading || schoolClass.status !== "active"}
                        onClick={() => saveRoster.mutate({ classId: schoolClass.id, studentIds: rosterStudentIds })}
                      >
                        {saveRoster.isPending ? "Saving…" : "Save roster"}
                      </Button>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {students.data?.map((student) => (
                          <label key={student.userId} className="flex items-center gap-2 rounded-md border p-2 text-sm">
                            <input type="checkbox" checked={rosterStudentIds.includes(student.userId)} onChange={() => toggleRosterStudent(student.userId)} />
                            {student.fullName}
                          </label>
                        ))}
                      </div>
                      {schoolClass.status !== "active" && <p className="text-xs text-muted-foreground">Restore this class before changing its roster.</p>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
          </TabsContent>
        )}

        {isStaff && (
          <TabsContent value="publish" className="mt-0">
      {isStaff && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Upload className="h-5 w-5" />Publish a resource</CardTitle>
            <CardDescription>Choose students, classes, or both. PDF files are private and can be up to 3 MB.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Button
              disabled={publish.isPending || students.isLoading || classes.isLoading || !title.trim() || (!studentIds.length && !classIds.length) || (!content.trim() && !file)}
              onClick={() => publish.mutate()}
            >
              {publish.isPending ? "Publishing…" : "Publish resource"}
            </Button>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-2 text-sm font-medium">Resource type
                <select
                  className="h-10 rounded-md border bg-background px-3 text-sm"
                  value={type}
                  onChange={(event) => setType(event.currentTarget.value as "material" | "assignment")}
                >
                  <option value="material">Notes / learning material</option>
                  <option value="assignment">Assignment</option>
                </select>
              </label>
              <label className="grid gap-2 text-sm font-medium">Title
                <Input value={title} maxLength={200} onChange={(event) => setTitle(event.currentTarget.value)} />
              </label>
            </div>
            <label className="grid gap-2 text-sm font-medium">
              {type === "assignment" ? "Instructions" : "Notes (optional if attaching a PDF)"}
              <Textarea value={content} maxLength={30_000} onChange={(event) => setContent(event.currentTarget.value)} />
            </label>
            {type === "assignment" && (
              <label className="grid max-w-sm gap-2 text-sm font-medium">Due date (optional)
                <Input type="datetime-local" value={dueAt} onChange={(event) => setDueAt(event.currentTarget.value)} />
              </label>
            )}
            <div className="grid gap-2">
              <Label htmlFor={`school-resource-pdf-${schoolId}`}>Attach a PDF (optional, max 3 MB)</Label>
              <Input
                id={`school-resource-pdf-${schoolId}`}
                key={file?.name ?? "empty"}
                type="file"
                accept="application/pdf,.pdf"
                onChange={(event) => {
                  const selectedFile = event.currentTarget.files?.[0] ?? null;
                  if (selectedFile && selectedFile.size > 3 * 1024 * 1024) {
                    setFile(null);
                    toast({ title: "PDF is too large", description: "Choose a PDF file up to 3 MB.", variant: "destructive" });
                    return;
                  }
                  setFile(selectedFile);
                }}
              />
              {file && <p className="text-sm text-muted-foreground">{file.name} ({(file.size / 1024 / 1024).toFixed(2)} MB)</p>}
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">Assign to students</legend>
              {students.isLoading && <p className="text-sm text-muted-foreground">Loading eligible students…</p>}
              {students.error && <p role="alert" className="text-sm text-destructive">{getSchoolApiErrorMessage(students.error)}</p>}
              {!students.isLoading && !students.error && !students.data?.length && (
                <p className="text-sm text-muted-foreground">No eligible students. Add student seats in the school workspace first.</p>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                {students.data?.map((student) => (
                  <label key={student.userId} className="flex items-center gap-2 rounded-md border p-3 text-sm">
                    <input type="checkbox" checked={studentIds.includes(student.userId)} onChange={() => toggleStudent(student.userId)} />
                    {student.fullName}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">Assign to classes</legend>
              {classes.isLoading && <p className="text-sm text-muted-foreground">Loading classes…</p>}
              {classes.error && <p role="alert" className="text-sm text-destructive">{getSchoolApiErrorMessage(classes.error)}</p>}
              {!classes.isLoading && !classes.error && !classes.data?.some((schoolClass) => schoolClass.status === "active") && (
                <p className="text-sm text-muted-foreground">Create an active class to assign resources to a whole class.</p>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                {classes.data?.filter((schoolClass) => schoolClass.status === "active").map((schoolClass) => (
                  <label key={schoolClass.id} className="flex items-center gap-2 rounded-md border p-3 text-sm">
                    <input type="checkbox" checked={classIds.includes(schoolClass.id)} onChange={() => toggleClass(schoolClass.id)} />
                    {schoolClass.name} · {schoolClass.academic_year}
                  </label>
                ))}
              </div>
            </fieldset>
          </CardContent>
        </Card>
      )}
          </TabsContent>
        )}

        <TabsContent value="resources" className="mt-0 space-y-4">
      {resources.isLoading && <p className="text-sm text-muted-foreground">Loading resources…</p>}
      {resources.error && <p role="alert" className="text-sm text-destructive">{getSchoolApiErrorMessage(resources.error)}</p>}
      {!resources.isLoading && !resources.error && !resources.data?.length && (
        <Card><CardContent className="py-8 text-center text-muted-foreground">
          <FileText className="mx-auto mb-3 h-8 w-8" />
          {isStaff ? "No school learning resources have been published." : "Your school has not assigned learning resources to you yet."}
        </CardContent></Card>
      )}

      <div className="grid gap-4">
        {resources.data?.map((resource) => {
          const targetNames = (resource.student_ids ?? [])
            .map((id) => students.data?.find((student) => student.userId === id)?.fullName ?? id)
            .join(", ");
          return (
            <Card key={resource.id}>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-lg">
                      {resource.type === "assignment" ? <ClipboardList className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
                      {resource.title}
                    </CardTitle>
                    <CardDescription>
                      {resource.type === "assignment" ? "Assignment" : "Learning material"}
                      {formatDueDate(resource.due_at) ? ` · Due ${formatDueDate(resource.due_at)}` : ""}
                      {resource.status === "archived" ? " · Archived" : ""}
                    </CardDescription>
                  </div>
                  {isStaff && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={setStatus.isPending}
                      onClick={() => setStatus.mutate({
                        resourceId: resource.id,
                        status: resource.status === "active" ? "archived" : "active",
                      })}
                    >
                      {resource.status === "active"
                        ? <><Archive className="mr-2 h-4 w-4" />Archive</>
                        : <><ArchiveRestore className="mr-2 h-4 w-4" />Restore</>}
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {!!resource.content && <QuizMarkdownContent source={resource.content} enableImageLightbox />}
                {resource.file_name && resource.status === "active" && (
                  <Button type="button" variant="outline" onClick={() => void download(resource.id)}>
                    <Download className="mr-2 h-4 w-4" />Download {resource.file_name}
                  </Button>
                )}
                {isStaff && <p className="text-xs text-muted-foreground">Assigned to: {[targetNames, (resource.class_ids ?? []).map((id) => {
                  const targetClass = classes.data?.find((schoolClass) => schoolClass.id === id);
                  return targetClass ? `${targetClass.name} (${targetClass.academic_year})` : id;
                }).join(", ")].filter(Boolean).join("; ")}</p>}
              </CardContent>
            </Card>
          );
        })}
      </div>
        </TabsContent>
      </Tabs>
    </section>
  );
}
