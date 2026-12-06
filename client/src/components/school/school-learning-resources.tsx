import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, ClipboardList, Copy, Download, FileText, Upload } from "lucide-react";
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
import {
  parseSchoolClassRosterCsv,
  type SchoolClass,
  type SchoolClassJoinRequest,
} from "@shared/school-classes";
import type { SchoolLearningResource } from "@shared/school-resources";

interface EligibleStudent {
  userId: string;
  fullName: string;
  email: string;
}

interface SchoolLearningResourcesProps {
  schoolId: string;
  isStaff: boolean;
  isSchoolAdmin: boolean;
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

export function SchoolLearningResources({ schoolId, isStaff, isSchoolAdmin, staffAccessReady }: SchoolLearningResourcesProps) {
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
  const [rosterSearch, setRosterSearch] = useState("");
  const [rosterCsvSummary, setRosterCsvSummary] = useState("");
  const [classJoinCodes, setClassJoinCodes] = useState<Record<string, string>>({});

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
  const joinRequests = useQuery<SchoolClassJoinRequest[]>({
    queryKey: ["/api/schools", schoolId, "learning", "classes", editingClassId, "join-requests"],
    queryFn: () => apiRequest("GET", `/api/schools/${schoolId}/learning/classes/${editingClassId}/join-requests`),
    enabled: !!schoolId && isSchoolAdmin && !!editingClassId,
  });
  const filteredRosterStudents = useMemo(() => {
    const search = rosterSearch.trim().toLowerCase();
    return (students.data ?? []).filter((student) =>
      !search || student.fullName.toLowerCase().includes(search) || student.email.toLowerCase().includes(search),
    );
  }, [rosterSearch, students.data]);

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

  const createClassJoinCode = useMutation({
    mutationFn: (classId: string) => apiRequest(
      "POST",
      `/api/schools/${schoolId}/learning/classes/${classId}/join-code`,
      {},
    ) as Promise<{ code: string }>,
    onSuccess: (result, classId) => {
      setClassJoinCodes((current) => ({ ...current, [classId]: result.code }));
      toast({ title: "Class request code created", description: "Creating another code will invalidate this one." });
    },
    onError: (error: Error) => toast({ title: "Could not create class code", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const reviewJoinRequest = useMutation({
    mutationFn: ({ classId, requestId, decision }: { classId: string; requestId: string; decision: "approve" | "deny" }) => apiRequest(
      "POST",
      `/api/schools/${schoolId}/learning/classes/${classId}/join-requests/${requestId}/review`,
      { decision },
    ),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/schools", schoolId, "learning", "classes", editingClassId, "join-requests"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/schools", schoolId, "learning", "classes"] }),
      ]);
      toast({ title: "Class request reviewed" });
    },
    onError: (error: Error) => toast({ title: "Could not review class request", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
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
  const importRosterCsv = async (file: File) => {
    if (file.size > 1_000_000) throw new Error("Roster CSV must be 1 MB or smaller.");
    const parsed = parseSchoolClassRosterCsv(await file.text());
    const studentsByEmail = new Map((students.data ?? []).map((student) => [student.email.toLowerCase(), student]));
    const unmatchedEmails: string[] = [];
    const matchedIds = parsed.emails
      .map((email) => {
        const student = studentsByEmail.get(email);
        if (!student) unmatchedEmails.push(email);
        return student?.userId;
      })
      .filter((userId): userId is string => !!userId);
    const nextRosterIds = Array.from(new Set([...rosterStudentIds, ...matchedIds]));
    if (nextRosterIds.length > 500) {
      setRosterCsvSummary("A class roster can contain no more than 500 students. Remove some selections before importing this CSV.");
      return;
    }
    setRosterStudentIds(nextRosterIds);
    setRosterCsvSummary(
      `${matchedIds.length} eligible student${matchedIds.length === 1 ? "" : "s"} selected; `
      + `${unmatchedEmails.length} unmatched or ineligible email${unmatchedEmails.length === 1 ? "" : "s"}`
      + `${unmatchedEmails.length ? ` (${unmatchedEmails.slice(0, 10).join(", ")}${unmatchedEmails.length > 10 ? ", …" : ""})` : ""}; `
      + `${parsed.invalidRows} invalid row${parsed.invalidRows === 1 ? "" : "s"}. Save the roster to apply changes.`,
    );
  };
  const copyClassJoinCode = async (code: string) => {
    try {
      if (!navigator.clipboard) throw new Error("Clipboard access is unavailable in this browser.");
      await navigator.clipboard.writeText(code);
      toast({ title: "Class request code copied" });
    } catch (error) {
      toast({
        title: "Could not copy class request code",
        description: getSchoolApiErrorMessage(error),
        variant: "destructive",
      });
    }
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
            <CardDescription>Create classes for an academic year, add students individually or from a CSV, review class requests, and target resources to a whole class.</CardDescription>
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
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" size="sm" variant="outline" onClick={() => {
                        setEditingClassId(editingClassId === schoolClass.id ? "" : schoolClass.id);
                        setRosterStudentIds(schoolClass.student_ids ?? []);
                        setRosterCsvSummary("");
                        setRosterSearch("");
                      }}>
                        {editingClassId === schoolClass.id
                          ? "Close roster"
                          : isSchoolAdmin ? "Roster, CSV + requests" : "Roster / CSV upload"}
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
                      {isSchoolAdmin && schoolClass.status === "active" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={createClassJoinCode.isPending}
                          onClick={() => createClassJoinCode.mutate(schoolClass.id)}
                        >
                          {createClassJoinCode.isPending ? "Creating code…" : "Create class request code"}
                        </Button>
                      )}
                    </div>
                  </div>
                  {classJoinCodes[schoolClass.id] && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md bg-muted/40 p-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs text-muted-foreground">Class request code · share privately</p>
                        <code className="break-all font-mono">{classJoinCodes[schoolClass.id]}</code>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void copyClassJoinCode(classJoinCodes[schoolClass.id])}
                      >
                        <Copy className="mr-2 h-4 w-4" />Copy code
                      </Button>
                    </div>
                  )}
                  {editingClassId === schoolClass.id && (
                    <div className="mt-3 space-y-3 border-t pt-3">
                      <p className="text-sm text-muted-foreground">
                        Add students with the checklist or import a CSV containing an email column. Only existing school students with active student seats are eligible; this does not assign seats. Class rosters are limited to 500 students.
                      </p>
                      <Button
                        type="button"
                        disabled={saveRoster.isPending || students.isLoading || schoolClass.status !== "active"}
                        onClick={() => saveRoster.mutate({ classId: schoolClass.id, studentIds: rosterStudentIds })}
                      >
                        {saveRoster.isPending ? "Saving…" : "Save class roster"}
                      </Button>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor={`roster-search-${schoolClass.id}`}>Find an eligible student</Label>
                          <Input
                            id={`roster-search-${schoolClass.id}`}
                            value={rosterSearch}
                            onChange={(event) => setRosterSearch(event.currentTarget.value)}
                            placeholder="Search by name or email"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor={`roster-csv-${schoolClass.id}`}>Bulk add from CSV</Label>
                          <Input
                            id={`roster-csv-${schoolClass.id}`}
                            type="file"
                            accept=".csv,text/csv"
                            disabled={students.isLoading || schoolClass.status !== "active"}
                            onChange={(event) => {
                              const selectedFile = event.currentTarget.files?.[0];
                              if (selectedFile) {
                                void importRosterCsv(selectedFile).catch((error: unknown) => {
                                  toast({
                                    title: "Could not read roster CSV",
                                    description: getSchoolApiErrorMessage(error),
                                    variant: "destructive",
                                  });
                                });
                              }
                              event.currentTarget.value = "";
                            }}
                          />
                          <p className="text-xs text-muted-foreground">One email per row, or a CSV with an “email” column. Import selects matches; save the roster to apply.</p>
                        </div>
                      </div>
                      {rosterCsvSummary && <p role="status" className="text-sm text-muted-foreground">{rosterCsvSummary}</p>}
                      {students.isError && <p role="alert" className="text-sm text-destructive">{getSchoolApiErrorMessage(students.error)}</p>}
                      {!students.isLoading && !students.isError && students.data?.length === 0 && (
                        <p className="text-sm text-muted-foreground">No eligible students yet. Add them as school students and assign student seats in My schools first.</p>
                      )}
                      <div className="grid gap-2 sm:grid-cols-2">
                        {filteredRosterStudents.map((student) => (
                          <label key={student.userId} className="flex items-center gap-2 rounded-md border p-2 text-sm">
                            <input
                              type="checkbox"
                              checked={rosterStudentIds.includes(student.userId)}
                              disabled={!rosterStudentIds.includes(student.userId) && rosterStudentIds.length >= 500}
                              onChange={() => toggleRosterStudent(student.userId)}
                            />
                            <span className="min-w-0">
                              <span className="block truncate">{student.fullName}</span>
                              <span className="block truncate text-xs text-muted-foreground">{student.email}</span>
                            </span>
                          </label>
                        ))}
                      </div>
                      {schoolClass.status !== "active" && <p className="text-xs text-muted-foreground">Restore this class before changing its roster.</p>}

                      {isSchoolAdmin && schoolClass.status === "active" && (
                        <section className="space-y-3 rounded-md border-t pt-3">
                          <div>
                            <h4 className="font-medium">Student join requests</h4>
                            <p className="text-sm text-muted-foreground">Students can request this class from School learning or use a class request code. Requests need school-admin approval.</p>
                          </div>
                          {joinRequests.isLoading && <p className="text-sm text-muted-foreground">Loading pending requests…</p>}
                          {joinRequests.isError && <p role="alert" className="text-sm text-destructive">{getSchoolApiErrorMessage(joinRequests.error)}</p>}
                          {!joinRequests.isLoading && !joinRequests.isError && !joinRequests.data?.length && (
                            <p className="text-sm text-muted-foreground">No pending requests for this class.</p>
                          )}
                          {joinRequests.data?.map((request) => (
                            <div key={request.id} className="flex flex-col gap-3 rounded-md border p-3 sm:flex-row sm:items-center sm:justify-between">
                              <div className="min-w-0">
                                <p className="font-medium">{request.student_name}</p>
                                <p className="truncate text-sm text-muted-foreground">{request.student_email} · requested {new Date(request.requested_at).toLocaleDateString()}</p>
                              </div>
                              <div className="flex gap-2">
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={reviewJoinRequest.isPending}
                                  onClick={() => reviewJoinRequest.mutate({ classId: schoolClass.id, requestId: request.id, decision: "approve" })}
                                >
                                  Approve
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={reviewJoinRequest.isPending}
                                  onClick={() => reviewJoinRequest.mutate({ classId: schoolClass.id, requestId: request.id, decision: "deny" })}
                                >
                                  Decline
                                </Button>
                              </div>
                            </div>
                          ))}
                        </section>
                      )}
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
