import { useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound, School as SchoolIcon, UserPlus, Users } from "lucide-react";
import { Link, useLocation } from "wouter";
import { Navbar } from "@/components/navbar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth-context";
import type {
  SchoolMemberSummary,
  SchoolPerformanceConsentStatus,
  SchoolPerformanceReport,
  SchoolStudentPerformance,
  SchoolWorkspace,
} from "@shared/schema";

interface CreatedSchoolJoinCode {
  id: string;
  code: string;
  expiresAt: string;
}

interface CreatedSchoolInvitation {
  email: string;
  role: string;
  token: string;
  expiresAt: string;
}

function mergePerformancePages(pages: SchoolPerformanceReport[]): SchoolStudentPerformance[] {
  const studentsById = new Map<string, SchoolStudentPerformance>();
  const mergeById = <T extends { id: string }>(existing: T[], incoming: T[]) => {
    const merged = [...existing];
    const ids = new Set(existing.map((item) => item.id));
    for (const item of incoming) {
      if (ids.has(item.id)) continue;
      ids.add(item.id);
      merged.push(item);
    }
    return merged;
  };

  for (const page of pages) {
    for (const student of page.students) {
      const current = studentsById.get(student.userId);
      if (!current) {
        studentsById.set(student.userId, {
          ...student,
          quizAttempts: [...student.quizAttempts],
          cbtAttempts: [...student.cbtAttempts],
          projectSubmissions: [...student.projectSubmissions],
        });
      } else if (!student.consentedAt) {
        studentsById.set(student.userId, {
          ...current,
          consentedAt: null,
          quizAttempts: [],
          cbtAttempts: [],
          projectSubmissions: [],
        });
      } else {
        studentsById.set(student.userId, {
          ...current,
          consentedAt: student.consentedAt,
          quizAttempts: mergeById(current.quizAttempts, student.quizAttempts),
          cbtAttempts: mergeById(current.cbtAttempts, student.cbtAttempts),
          projectSubmissions: mergeById(current.projectSubmissions, student.projectSubmissions),
        });
      }
    }
  }

  return Array.from(studentsById.values()).sort((a, b) => a.fullName.localeCompare(b.fullName));
}

export default function SchoolsPage() {
  const { user, isAuthenticated } = useAuth();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [joinCode, setJoinCode] = useState("");
  const [selectedSchoolId, setSelectedSchoolId] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("student");
  const [createdCode, setCreatedCode] = useState<CreatedSchoolJoinCode | null>(null);
  const [createdInvitation, setCreatedInvitation] = useState<CreatedSchoolInvitation | null>(null);
  const acceptingToken = useRef<string | null>(null);
  const urlInvitation = new URLSearchParams(window.location.search).get("invite");
  const savedInvitation = window.sessionStorage.getItem("pending-school-invitation");
  const invitationToken = urlInvitation || savedInvitation;

  useEffect(() => {
    if (urlInvitation) {
      window.sessionStorage.setItem("pending-school-invitation", urlInvitation);
    }
    if (!isAuthenticated && !invitationToken) setLocation("/login");
  }, [invitationToken, isAuthenticated, setLocation, urlInvitation]);

  const schools = useQuery<SchoolWorkspace[]>({
    queryKey: ["/api/schools", user?.id],
    queryFn: () => apiRequest("GET", "/api/schools"),
    enabled: isAuthenticated && !!user?.id,
  });

  useEffect(() => {
    if (!selectedSchoolId && schools.data?.length) setSelectedSchoolId(schools.data[0].id);
    if (selectedSchoolId && schools.data && !schools.data.some((school) => school.id === selectedSchoolId)) {
      setSelectedSchoolId(schools.data[0]?.id ?? "");
    }
  }, [schools.data, selectedSchoolId]);

  const selectedSchool = schools.data?.find((school) => school.id === selectedSchoolId);
  const isSchoolAdmin = selectedSchool?.role === "school_admin";
  const members = useQuery<SchoolMemberSummary[]>({
    queryKey: ["/api/schools", selectedSchoolId, "members"],
    queryFn: () => apiRequest("GET", `/api/schools/${selectedSchoolId}/members`),
    enabled: !!selectedSchoolId && isSchoolAdmin,
  });
  const performanceReport = useInfiniteQuery({
    queryKey: ["/api/schools", selectedSchoolId, "performance"],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => apiRequest(
      "GET",
      `/api/schools/${selectedSchoolId}/performance?page=${pageParam}`,
    ) as Promise<SchoolPerformanceReport>,
    getNextPageParam: (lastPage) => lastPage.hasMore ? lastPage.page + 1 : undefined,
    enabled: !!selectedSchoolId && isSchoolAdmin,
  });
  const performanceStudents = useMemo(
    () => mergePerformancePages(performanceReport.data?.pages ?? []),
    [performanceReport.data],
  );
  const isStudentMember = selectedSchool?.role === "student" && user?.role === "student";
  const performanceConsent = useQuery<SchoolPerformanceConsentStatus>({
    queryKey: ["/api/schools", selectedSchoolId, "performance-consent"],
    queryFn: () => apiRequest("GET", `/api/schools/${selectedSchoolId}/performance-consent`),
    enabled: !!selectedSchoolId && isStudentMember,
  });

  const acceptInvitation = useMutation({
    mutationFn: (token: string) => apiRequest("POST", "/api/schools/invitations/accept", { token }),
    onSuccess: async () => {
      window.sessionStorage.removeItem("pending-school-invitation");
      window.history.replaceState({}, "", "/schools");
      acceptingToken.current = null;
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", user?.id] });
      toast({ title: "School invitation accepted", description: "You have joined the school." });
    },
    onError: (error: Error) => {
      acceptingToken.current = null;
      toast({ title: "Could not accept school invitation", description: error.message, variant: "destructive" });
    },
  });

  useEffect(() => {
    if (!isAuthenticated || !invitationToken || acceptingToken.current === invitationToken) return;
    acceptingToken.current = invitationToken;
    acceptInvitation.mutate(invitationToken);
  }, [invitationToken, isAuthenticated]);

  const joinSchool = useMutation({
    mutationFn: () => apiRequest("POST", "/api/schools/join", { code: joinCode }),
    onSuccess: async () => {
      setJoinCode("");
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", user?.id] });
      toast({ title: "You joined the school", description: "Your Learnpedia account and learning history remain yours." });
    },
    onError: (error: Error) => toast({ title: "Could not join school", description: error.message, variant: "destructive" }),
  });

  const createJoinCode = useMutation({
    mutationFn: () => apiRequest("POST", `/api/schools/${selectedSchoolId}/join-codes`, {}),
    onSuccess: (code: CreatedSchoolJoinCode) => {
      setCreatedCode(code);
      toast({ title: "New student join code created", description: "Creating a new code replaces the previous active code." });
    },
    onError: (error: Error) => toast({ title: "Could not create join code", description: error.message, variant: "destructive" }),
  });

  const createInvitation = useMutation({
    mutationFn: () => apiRequest("POST", `/api/schools/${selectedSchoolId}/invitations`, {
      email: inviteEmail,
      role: inviteRole,
    }),
    onSuccess: (invitation: CreatedSchoolInvitation) => {
      setCreatedInvitation(invitation);
      setInviteEmail("");
      toast({ title: "Invitation created", description: "Share the invitation link with the named email address." });
    },
    onError: (error: Error) => toast({ title: "Could not invite member", description: error.message, variant: "destructive" }),
  });

  const removeMember = useMutation({
    mutationFn: (userId: string) => apiRequest("DELETE", `/api/schools/${selectedSchoolId}/members/${userId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/schools", selectedSchoolId, "members"] }),
    onError: (error: Error) => toast({ title: "Could not remove member", description: error.message, variant: "destructive" }),
  });

  const leaveSchool = useMutation({
    mutationFn: () => apiRequest("DELETE", `/api/schools/${selectedSchoolId}/membership`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", user?.id] });
      setSelectedSchoolId("");
      toast({ title: "School affiliation ended", description: "Your Learnpedia account and personal learning history were not deleted." });
    },
    onError: (error: Error) => toast({ title: "Could not leave school", description: error.message, variant: "destructive" }),
  });

  const updatePerformanceConsent = useMutation({
    mutationFn: (consented: boolean) => consented
      ? apiRequest("POST", `/api/schools/${selectedSchoolId}/performance-consent`, {})
      : apiRequest("DELETE", `/api/schools/${selectedSchoolId}/performance-consent`),
    onSuccess: async (_status: SchoolPerformanceConsentStatus, consented: boolean) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/schools", selectedSchoolId, "performance-consent"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/schools", selectedSchoolId, "performance"] }),
      ]);
      toast({
        title: consented ? "Performance sharing enabled" : "Performance sharing withdrawn",
        description: consented
          ? "This school can now view your shared Learnpedia assessment results."
          : "This school can no longer view your shared performance.",
      });
    },
    onError: (error: Error) => toast({ title: "Could not update performance sharing", description: error.message, variant: "destructive" }),
  });

  const copyToClipboard = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast({ title: `${label} copied` });
    } catch (error) {
      console.error("Could not copy school invitation details:", error);
      toast({ title: "Could not copy", description: "Select and copy the displayed value manually.", variant: "destructive" });
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <main className="mx-auto max-w-3xl px-4 py-12">
          <Card>
            <CardHeader>
              <CardTitle>Sign in to accept your school invitation</CardTitle>
              <CardDescription>Use the Learnpedia account with the email address that received this invitation.</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild><Link href="/login">Sign in</Link></Button>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
        <header>
          <p className="text-sm font-medium text-primary">Learnpedia partnerships</p>
          <h1 className="mt-1 text-3xl font-bold">My schools</h1>
          <p className="mt-2 text-muted-foreground">
            Your Learnpedia account is personal. You can belong to multiple schools without transferring your subscriptions or learning history.
          </p>
        </header>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><KeyRound className="h-5 w-5" />Join a school</CardTitle>
            <CardDescription>Enter a valid code supplied by a school administrator. Joining creates a school affiliation, not a course subscription.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 sm:flex-row">
            <Input
              aria-label="School join code"
              value={joinCode}
              onChange={(event) => setJoinCode(event.currentTarget.value.toUpperCase())}
              placeholder="Enter school code"
              autoComplete="off"
            />
            <Button disabled={!joinCode.trim() || joinSchool.isPending} onClick={() => joinSchool.mutate()}>
              {joinSchool.isPending ? "Joining…" : "Join school"}
            </Button>
          </CardContent>
        </Card>

        {schools.isLoading ? (
          <Card><CardContent className="p-8 text-center text-muted-foreground">Loading your schools…</CardContent></Card>
        ) : schools.isError ? (
          <Card>
            <CardContent className="p-8 text-center">
              <p className="text-destructive">Could not load your school memberships.</p>
              <Button className="mt-3" variant="outline" onClick={() => schools.refetch()}>Try again</Button>
            </CardContent>
          </Card>
        ) : !schools.data?.length ? (
          <Card>
            <CardContent className="p-8 text-center">
              <SchoolIcon className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
              <p className="font-medium">You are not affiliated with a school yet.</p>
              <p className="mt-1 text-sm text-muted-foreground">Ask a school administrator for a join code or invitation.</p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <Card>
              <CardHeader>
                <CardTitle>Your affiliations</CardTitle>
                <CardDescription>You may belong to more than one school.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {schools.data.map((school) => (
                  <button
                    key={school.id}
                    type="button"
                    onClick={() => {
                      setSelectedSchoolId(school.id);
                      setCreatedCode(null);
                      setCreatedInvitation(null);
                    }}
                    className={`w-full rounded-md border p-3 text-left ${selectedSchoolId === school.id ? "border-primary bg-primary/5" : "hover:bg-muted/50"}`}
                  >
                    <span className="block font-medium">{school.name}</span>
                    <span className="text-sm text-muted-foreground">{school.cityOrLga}, {school.state} · {school.role.replace("_", " ")}</span>
                  </button>
                ))}
              </CardContent>
            </Card>

            {selectedSchool && (
              <div className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle>{selectedSchool.name}</CardTitle>
                    <CardDescription>{selectedSchool.cityOrLga}, {selectedSchool.state} · Learning Partner</CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-wrap gap-3">
                    <Button variant="outline" disabled={leaveSchool.isPending} onClick={() => leaveSchool.mutate()}>
                      Leave school
                    </Button>
                  </CardContent>
                </Card>

                {isStudentMember && (
                  <Card>
                    <CardHeader>
                      <CardTitle>Share your learning performance</CardTitle>
                      <CardDescription>
                        This choice applies only to {selectedSchool.name}. If enabled, its school administrators can see your past and future Learnpedia quiz and CBT scores, plus project titles and submission statuses. Project links and descriptions are not shared. You can withdraw consent at any time; this stops future access but cannot remove information already viewed by the school.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {performanceConsent.isLoading ? (
                        <p className="text-sm text-muted-foreground">Loading your sharing preference…</p>
                      ) : performanceConsent.isError ? (
                        <div>
                          <p className="text-sm text-destructive">Could not load your sharing preference.</p>
                          <Button className="mt-2" size="sm" variant="outline" onClick={() => performanceConsent.refetch()}>Try again</Button>
                        </div>
                      ) : (
                        <>
                          <p className="text-sm">
                            {performanceConsent.data?.consented
                              ? `Sharing is on${performanceConsent.data.consentedAt ? ` since ${new Date(performanceConsent.data.consentedAt).toLocaleDateString()}` : ""}.`
                              : "Sharing is off. Your results are not visible to this school."}
                          </p>
                          <Button
                            variant={performanceConsent.data?.consented ? "outline" : "default"}
                            disabled={updatePerformanceConsent.isPending}
                            onClick={() => updatePerformanceConsent.mutate(!performanceConsent.data?.consented)}
                          >
                            {updatePerformanceConsent.isPending
                              ? "Saving…"
                              : performanceConsent.data?.consented
                                ? "Withdraw consent"
                                : "I consent to share with this school"}
                          </Button>
                        </>
                      )}
                    </CardContent>
                  </Card>
                )}

                {isSchoolAdmin && (
                  <>
                    <Card>
                      <CardHeader>
                        <CardTitle>Student performance</CardTitle>
                        <CardDescription>
                          Only active student members who consented are shown with results. Quiz and CBT scores are included; project titles and statuses are shown without links or descriptions.
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        {performanceReport.isLoading ? <p className="text-sm text-muted-foreground">Loading student performance…</p> : null}
                        {performanceReport.isError ? (
                          <div>
                            <p className="text-sm text-destructive">Could not load student performance.</p>
                            <Button className="mt-2" size="sm" variant="outline" onClick={() => performanceReport.refetch()}>Try again</Button>
                          </div>
                        ) : null}
                        {!performanceReport.isLoading && !performanceReport.isError && !performanceStudents.length ? (
                          <p className="text-sm text-muted-foreground">No active student memberships yet.</p>
                        ) : null}
                        {performanceStudents.map((student) => (
                          <section key={student.userId} className="space-y-3 rounded-md border p-4">
                            <div>
                              <h3 className="font-semibold">{student.fullName}</h3>
                              {!student.consentedAt ? (
                                <p className="text-sm text-muted-foreground">Performance not shared</p>
                              ) : (
                                <p className="text-sm text-muted-foreground">
                                  Sharing consented {new Date(student.consentedAt).toLocaleDateString()}
                                </p>
                              )}
                            </div>
                            {student.consentedAt && (
                              <div className="grid gap-4 md:grid-cols-3">
                                <div>
                                  <h4 className="text-sm font-medium">Course quizzes</h4>
                                  {student.quizAttempts.length ? (
                                    <ul className="mt-2 space-y-2 text-sm">
                                      {student.quizAttempts.map((attempt) => (
                                        <li key={attempt.id}>
                                          <p className="font-medium">{attempt.quizTitle}</p>
                                          <p className="text-muted-foreground">
                                            {attempt.courseTitle} · {attempt.moduleTitle} · {attempt.score}/{attempt.totalQuestions} · {attempt.passed ? "Passed" : "Not passed"}
                                          </p>
                                          <p className="text-xs text-muted-foreground">{new Date(attempt.attemptedAt).toLocaleDateString()}</p>
                                        </li>
                                      ))}
                                    </ul>
                                  ) : <p className="mt-2 text-sm text-muted-foreground">No quiz results</p>}
                                </div>
                                <div>
                                  <h4 className="text-sm font-medium">CBT tests</h4>
                                  {student.cbtAttempts.length ? (
                                    <ul className="mt-2 space-y-2 text-sm">
                                      {student.cbtAttempts.map((attempt) => (
                                        <li key={attempt.id}>
                                          <p className="font-medium">
                                            {attempt.examType ? attempt.examType.toUpperCase() : "CBT"} · {attempt.mode}
                                          </p>
                                          <p className="text-muted-foreground">{attempt.score}/{attempt.totalQuestions} · {attempt.status}</p>
                                          <p className="text-xs text-muted-foreground">{new Date(attempt.submittedAt ?? attempt.startedAt).toLocaleDateString()}</p>
                                        </li>
                                      ))}
                                    </ul>
                                  ) : <p className="mt-2 text-sm text-muted-foreground">No CBT results</p>}
                                </div>
                                <div>
                                  <h4 className="text-sm font-medium">Project submissions</h4>
                                  {student.projectSubmissions.length ? (
                                    <ul className="mt-2 space-y-2 text-sm">
                                      {student.projectSubmissions.map((project) => (
                                        <li key={project.id}>
                                          <p className="font-medium">{project.title}</p>
                                          <p className="text-muted-foreground">{project.courseTitle} · {project.status}</p>
                                          <p className="text-xs text-muted-foreground">{new Date(project.submittedAt).toLocaleDateString()}</p>
                                        </li>
                                      ))}
                                    </ul>
                                  ) : <p className="mt-2 text-sm text-muted-foreground">No project submissions</p>}
                                </div>
                              </div>
                            )}
                          </section>
                        ))}
                        {performanceReport.hasNextPage && (
                          <Button
                            variant="outline"
                            disabled={performanceReport.isFetchingNextPage}
                            onClick={() => performanceReport.fetchNextPage()}
                          >
                            {performanceReport.isFetchingNextPage ? "Loading more results…" : "Load more results"}
                          </Button>
                        )}
                        {performanceReport.isFetchNextPageError && (
                          <div>
                            <p className="text-sm text-destructive">Could not load additional performance results.</p>
                            <Button className="mt-2" size="sm" variant="outline" onClick={() => performanceReport.fetchNextPage()}>
                              Try again
                            </Button>
                          </div>
                        )}
                      </CardContent>
                    </Card>

                    <Card>
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2"><Users className="h-5 w-5" />School members</CardTitle>
                        <CardDescription>Membership and school roles are separate from a person’s Learnpedia account role.</CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        {members.isLoading ? <p className="text-sm text-muted-foreground">Loading members…</p> : null}
                        {members.isError ? (
                          <div>
                            <p className="text-sm text-destructive">Could not load members.</p>
                            <Button className="mt-2" size="sm" variant="outline" onClick={() => members.refetch()}>Try again</Button>
                          </div>
                        ) : null}
                        {members.data?.map((member) => (
                          <div key={member.userId} className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0">
                              <p className="truncate font-medium">{member.fullName}</p>
                              <p className="truncate text-sm text-muted-foreground">{member.email} · {member.role.replace("_", " ")}</p>
                            </div>
                            {member.userId !== user?.id && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={removeMember.isPending}
                                onClick={() => removeMember.mutate(member.userId)}
                              >
                                Remove
                              </Button>
                            )}
                          </div>
                        ))}
                      </CardContent>
                    </Card>

                    <Card>
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2"><UserPlus className="h-5 w-5" />Invite a member</CardTitle>
                        <CardDescription>Create a one-time email-bound invitation link. The invited person must sign in using that email to accept.</CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px]">
                          <div className="space-y-2">
                            <Label htmlFor="school-invite-email">Email address</Label>
                            <Input id="school-invite-email" type="email" value={inviteEmail} onChange={(event) => setInviteEmail(event.currentTarget.value)} />
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="school-invite-role">School role</Label>
                            <select
                              id="school-invite-role"
                              className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                              value={inviteRole}
                              onChange={(event) => setInviteRole(event.currentTarget.value)}
                            >
                              <option value="student">Student</option>
                              <option value="teacher">Teacher / staff</option>
                              <option value="school_admin">School administrator</option>
                            </select>
                          </div>
                        </div>
                        <Button disabled={!inviteEmail.trim() || createInvitation.isPending} onClick={() => createInvitation.mutate()}>
                          {createInvitation.isPending ? "Creating invitation…" : "Create invitation"}
                        </Button>
                        {createdInvitation && (
                          <div className="space-y-2 rounded-md border bg-muted/40 p-3 text-sm">
                            <p>Invitation for <strong>{createdInvitation.email}</strong> · {createdInvitation.role.replace("_", " ")}. Expires {new Date(createdInvitation.expiresAt).toLocaleDateString()}.</p>
                            <div className="flex gap-2">
                              <Input readOnly value={`${window.location.origin}/schools?invite=${createdInvitation.token}`} aria-label="School invitation link" />
                              <Button
                                variant="outline"
                                size="icon"
                                aria-label="Copy invitation link"
                                onClick={() => copyToClipboard(`${window.location.origin}/schools?invite=${createdInvitation.token}`, "Invitation link")}
                              >
                                <Copy className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                        )}
                      </CardContent>
                    </Card>

                    <Card>
                      <CardHeader>
                        <CardTitle>Student join code</CardTitle>
                        <CardDescription>A code immediately adds a learner to this school as a student. It expires in 30 days and creating another code revokes the previous one.</CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        <Button variant="outline" disabled={createJoinCode.isPending} onClick={() => createJoinCode.mutate()}>
                          {createJoinCode.isPending ? "Creating code…" : "Create student join code"}
                        </Button>
                        {createdCode && (
                          <div className="flex flex-col gap-2 rounded-md border bg-muted/40 p-3 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                              <p className="font-mono text-lg font-semibold tracking-wider">{createdCode.code}</p>
                              <p className="text-xs text-muted-foreground">Expires {new Date(createdCode.expiresAt).toLocaleDateString()}. Share privately with your students.</p>
                            </div>
                            <Button variant="outline" size="sm" onClick={() => copyToClipboard(createdCode.code, "Join code")}>
                              <Copy className="mr-2 h-4 w-4" />Copy code
                            </Button>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
