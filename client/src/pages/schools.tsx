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
import { getSchoolAccessIssue, getSchoolApiErrorMessage } from "@/lib/school-errors";
import { useAuth } from "@/lib/auth-context";
import { SCHOOL_PLANS, type SchoolPlanId } from "@shared/school-plans";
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

interface SchoolMemberWithSeat extends SchoolMemberSummary {
  hasStudentSeat: boolean;
}

interface SchoolBillingInvoice {
  id: string;
  plan: SchoolPlanId;
  student_addon_blocks: number;
  total_amount: number;
  discount_percent: number;
  discount_amount: number;
  status: "pending" | "paid" | "failed" | "refunded";
  authorization_url: string | null;
  created_at: string;
  expires_at: string;
  term_starts_at: string | null;
  term_ends_at: string | null;
}

interface SchoolBilling {
  entitlement: {
    plan: SchoolPlanId;
    startsAt: string;
    endsAt: string;
    studentAddonBlocks: number;
  } | null;
  usage: { studentSeatsAssigned: number; teacherSeatsAssigned: number };
  invoices: SchoolBillingInvoice[];
}

interface SchoolInvoiceQuote {
  plan: SchoolPlanId;
  studentAddonBlocks: number;
  baseAmount: number;
  addonAmount: number;
  discountPercent: number;
  discountAmount: number;
  totalAmount: number;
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
  const [selectedSchoolId, setSelectedSchoolId] = useState(
    () => new URLSearchParams(window.location.search).get("schoolId") ?? "",
  );
  const [schoolPanel, setSchoolPanel] = useState<"overview" | "members" | "invitations" | "billing" | "performance" | "sharing">(
    () => {
      const section = new URLSearchParams(window.location.search).get("section");
      return section === "billing" || section === "members" || section === "invitations"
        || section === "performance" || section === "sharing" ? section : "overview";
    },
  );
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("student");
  const [createdCode, setCreatedCode] = useState<CreatedSchoolJoinCode | null>(null);
  const [createdInvitation, setCreatedInvitation] = useState<CreatedSchoolInvitation | null>(null);
  const [billingPlan, setBillingPlan] = useState<SchoolPlanId>("basic");
  const [addonBlocks, setAddonBlocks] = useState("0");
  const [couponCode, setCouponCode] = useState("");
  const [billingQuote, setBillingQuote] = useState<SchoolInvoiceQuote | null>(null);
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
  const billing = useQuery<SchoolBilling>({
    queryKey: ["/api/schools", selectedSchoolId, "billing"],
    queryFn: () => apiRequest("GET", `/api/schools/${selectedSchoolId}/billing`),
    enabled: !!selectedSchoolId && isSchoolAdmin,
    refetchInterval: (query) => query.state.data?.invoices.some((invoice) => invoice.status === "pending") ? 15_000 : false,
  });
  const hasActiveSchoolSubscription = !!billing.data?.entitlement;
  const members = useQuery<SchoolMemberWithSeat[]>({
    queryKey: ["/api/schools", selectedSchoolId, "members"],
    queryFn: () => apiRequest("GET", `/api/schools/${selectedSchoolId}/members`),
    enabled: !!selectedSchoolId && isSchoolAdmin && hasActiveSchoolSubscription,
  });
  const performanceReport = useInfiniteQuery({
    queryKey: ["/api/schools", selectedSchoolId, "performance"],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => apiRequest(
      "GET",
      `/api/schools/${selectedSchoolId}/performance?page=${pageParam}`,
    ) as Promise<SchoolPerformanceReport>,
    getNextPageParam: (lastPage) => lastPage.hasMore ? lastPage.page + 1 : undefined,
    enabled: !!selectedSchoolId && isSchoolAdmin && hasActiveSchoolSubscription,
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
      toast({ title: "Could not accept school invitation", description: getSchoolApiErrorMessage(error), variant: "destructive" });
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
    onError: (error: Error) => toast({ title: "Could not join school", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const createJoinCode = useMutation({
    mutationFn: () => apiRequest("POST", `/api/schools/${selectedSchoolId}/join-codes`, {}),
    onSuccess: (code: CreatedSchoolJoinCode) => {
      setCreatedCode(code);
      toast({ title: "New student join code created", description: "Creating a new code replaces the previous active code." });
    },
    onError: (error: Error) => toast({ title: "Could not create join code", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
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
    onError: (error: Error) => toast({ title: "Could not invite member", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const invalidateSeatData = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["/api/schools", selectedSchoolId, "members"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/schools", selectedSchoolId, "billing"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/schools", selectedSchoolId, "entitlement"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/schools", selectedSchoolId, "learning"] }),
    ]);
  };

  const removeMember = useMutation({
    mutationFn: (userId: string) => apiRequest("DELETE", `/api/schools/${selectedSchoolId}/members/${userId}`),
    onSuccess: invalidateSeatData,
    onError: (error: Error) => toast({ title: "Could not remove member", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const assignStudentSeat = useMutation({
    mutationFn: (userId: string) => apiRequest("POST", `/api/schools/${selectedSchoolId}/seats`, {
      userId,
      role: "student",
    }),
    onSuccess: async () => {
      await invalidateSeatData();
      toast({ title: "Student seat assigned", description: "The school seat is now available for class and course enrollment." });
    },
    onError: (error: Error) => toast({ title: "Could not assign student seat", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const revokeStudentSeat = useMutation({
    mutationFn: (userId: string) => apiRequest(
      "DELETE",
      `/api/schools/${selectedSchoolId}/seats/student/${userId}`,
    ),
    onSuccess: async () => {
      await invalidateSeatData();
      toast({ title: "Student seat revoked", description: "Class access is removed and private-course access follows the 28-day grace period." });
    },
    onError: (error: Error) => toast({ title: "Could not revoke student seat", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const leaveSchool = useMutation({
    mutationFn: () => apiRequest("DELETE", `/api/schools/${selectedSchoolId}/membership`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", user?.id] });
      setSelectedSchoolId("");
      toast({ title: "School affiliation ended", description: "Your Learnpedia account and personal learning history were not deleted." });
    },
    onError: (error: Error) => toast({ title: "Could not leave school", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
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
    onError: (error: Error) => toast({ title: "Could not update performance sharing", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const previewSchoolInvoice = useMutation({
    mutationFn: () => apiRequest("POST", `/api/schools/${selectedSchoolId}/billing/quote`, {
      plan: billingPlan,
      studentAddonBlocks: Number(addonBlocks),
      couponCode: couponCode.trim() || undefined,
    }) as Promise<SchoolInvoiceQuote>,
    onSuccess: (quote) => setBillingQuote(quote),
    onError: (error: Error) => {
      setBillingQuote(null);
      toast({ title: "Could not calculate school invoice", description: getSchoolApiErrorMessage(error), variant: "destructive" });
    },
  });

  const checkoutSchoolInvoice = useMutation({
    mutationFn: () => apiRequest("POST", `/api/schools/${selectedSchoolId}/billing/checkout`, {
      plan: billingPlan,
      studentAddonBlocks: Number(addonBlocks),
      couponCode: couponCode.trim() || undefined,
    }) as Promise<{ authorizationUrl: string | null; paidByCoupon: boolean }>,
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", selectedSchoolId, "billing"] });
      if (result.authorizationUrl) {
        window.location.assign(result.authorizationUrl);
        return;
      }
      toast({ title: "School term activated", description: "The coupon covered the full plan price." });
      setBillingQuote(null);
    },
    onError: (error: Error) => toast({ title: "School checkout could not start", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
  });

  const refreshSchoolInvoice = useMutation({
    mutationFn: (invoiceId: string) => apiRequest(
      "POST",
      `/api/schools/${selectedSchoolId}/billing/invoices/${invoiceId}/refresh`,
      {},
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/schools", selectedSchoolId, "billing"] });
      toast({ title: "School payment status refreshed" });
    },
    onError: (error: Error) => toast({ title: "Could not refresh payment status", description: getSchoolApiErrorMessage(error), variant: "destructive" }),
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
          <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-3xl font-bold">My schools</h1>
            <Button asChild variant="outline"><Link href="/school-learning">School learning</Link></Button>
          </div>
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
                      setSchoolPanel("overview");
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
                  <CardContent className="p-3">
                    <nav aria-label="School workspace sections" className="flex flex-wrap gap-2">
                      <Button type="button" variant={schoolPanel === "overview" ? "default" : "outline"} aria-pressed={schoolPanel === "overview"} onClick={() => setSchoolPanel("overview")}>
                        Overview
                      </Button>
                      {isStudentMember && (
                        <Button type="button" variant={schoolPanel === "sharing" ? "default" : "outline"} aria-pressed={schoolPanel === "sharing"} onClick={() => setSchoolPanel("sharing")}>
                          Performance sharing
                        </Button>
                      )}
                      {isSchoolAdmin && (
                        <>
                          <Button type="button" variant={schoolPanel === "members" ? "default" : "outline"} aria-pressed={schoolPanel === "members"} onClick={() => setSchoolPanel("members")}>
                            Members
                          </Button>
                          <Button type="button" variant={schoolPanel === "invitations" ? "default" : "outline"} aria-pressed={schoolPanel === "invitations"} onClick={() => setSchoolPanel("invitations")}>
                            Invitations and join codes
                          </Button>
                          <Button type="button" variant={schoolPanel === "billing" ? "default" : "outline"} aria-pressed={schoolPanel === "billing"} onClick={() => setSchoolPanel("billing")}>
                            Billing
                          </Button>
                          <Button type="button" variant={schoolPanel === "performance" ? "default" : "outline"} aria-pressed={schoolPanel === "performance"} onClick={() => setSchoolPanel("performance")}>
                            Student performance
                          </Button>
                        </>
                      )}
                    </nav>
                  </CardContent>
                </Card>

                {schoolPanel === "overview" && (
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
                )}

                {isStudentMember && schoolPanel === "sharing" && (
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
                    {schoolPanel === "billing" && (
                    <Card>
                      <CardHeader>
                        <CardTitle>School subscription and billing</CardTitle>
                        <CardDescription>
                          School plans are separate from learner subscriptions. A paid term lasts 90 days from payment; renewal is manual. Student add-on blocks cost ₦5,000 each and are not discounted by coupons.
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-5">
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            disabled={previewSchoolInvoice.isPending || !addonBlocks.trim()}
                            onClick={() => previewSchoolInvoice.mutate()}
                          >
                            {previewSchoolInvoice.isPending ? "Calculating…" : "Preview invoice"}
                          </Button>
                          <Button
                            type="button"
                            disabled={!billingQuote || checkoutSchoolInvoice.isPending || !!billing.data?.invoices.some((invoice) => invoice.status === "pending")}
                            onClick={() => checkoutSchoolInvoice.mutate()}
                          >
                            {checkoutSchoolInvoice.isPending ? "Starting checkout…" : billingQuote?.totalAmount === 0 ? "Activate with coupon" : "Continue to Paystack"}
                          </Button>
                        </div>
                        {billing.isLoading && <p className="text-sm text-muted-foreground">Loading school billing…</p>}
                        {billing.isError && (
                          <div>
                            <p className="text-sm text-destructive">Could not load school billing information.</p>
                            <Button className="mt-2" size="sm" variant="outline" onClick={() => billing.refetch()}>Try again</Button>
                          </div>
                        )}
                        {!billing.isLoading && !billing.isError && !billing.data?.entitlement && (
                          <div role="status" className="rounded-md border border-amber-500/30 bg-amber-500/5 p-4 text-sm">
                            <p className="font-semibold">There is no active school subscription.</p>
                            <p className="mt-1 text-muted-foreground">Choose a plan below to renew access for this school. Learner subscriptions are separate.</p>
                          </div>
                        )}
                        {billing.data?.entitlement && (
                          <div className="rounded-md border bg-muted/30 p-3 text-sm">
                            <p className="font-semibold">
                              {SCHOOL_PLANS[billing.data.entitlement.plan].name} · active until{" "}
                              {new Date(billing.data.entitlement.endsAt).toLocaleDateString("en-NG")}
                            </p>
                            <p className="mt-1 text-muted-foreground">
                              {billing.data.usage.studentSeatsAssigned} student seats · {billing.data.usage.teacherSeatsAssigned} teacher seats assigned
                            </p>
                          </div>
                        )}

                        <div className="grid gap-4 sm:grid-cols-2">
                          <div className="space-y-2">
                            <Label htmlFor="school-billing-plan">School plan</Label>
                            <select
                              id="school-billing-plan"
                              className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                              value={billingPlan}
                              onChange={(event) => {
                                setBillingPlan(event.target.value as SchoolPlanId);
                                setBillingQuote(null);
                              }}
                            >
                              <option value="basic">School Basic · ₦50,000 / 90 days</option>
                              <option value="pro">School Pro · ₦120,000 / 90 days</option>
                            </select>
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="school-addon-blocks">Additional 50-student blocks</Label>
                            <Input
                              id="school-addon-blocks"
                              type="number"
                              min="0"
                              max="1000"
                              step="1"
                              value={addonBlocks}
                              onChange={(event) => {
                                setAddonBlocks(event.target.value);
                                setBillingQuote(null);
                              }}
                            />
                          </div>
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="school-coupon-code">Pilot coupon code (if provided)</Label>
                          <Input
                            id="school-coupon-code"
                            value={couponCode}
                            maxLength={32}
                            autoCapitalize="characters"
                            onChange={(event) => {
                              setCouponCode(event.target.value.toUpperCase());
                              setBillingQuote(null);
                            }}
                            placeholder="Enter code"
                          />
                        </div>
                        {billingQuote && (
                          <dl className="grid gap-2 rounded-md border p-3 text-sm sm:grid-cols-2">
                            <div><dt className="text-muted-foreground">Base plan</dt><dd className="font-medium">₦{billingQuote.baseAmount.toLocaleString("en-NG")}</dd></div>
                            <div><dt className="text-muted-foreground">Student add-ons</dt><dd className="font-medium">₦{billingQuote.addonAmount.toLocaleString("en-NG")}</dd></div>
                            {billingQuote.discountPercent > 0 && (
                              <div><dt className="text-muted-foreground">Coupon ({billingQuote.discountPercent}%, base plan only)</dt><dd className="font-medium">−₦{billingQuote.discountAmount.toLocaleString("en-NG")}</dd></div>
                            )}
                            <div><dt className="text-muted-foreground">Total due</dt><dd className="font-semibold">₦{billingQuote.totalAmount.toLocaleString("en-NG")}</dd></div>
                          </dl>
                        )}

                        <div className="space-y-3 border-t pt-4">
                          <h3 className="font-semibold">Recent invoices</h3>
                          {!billing.isLoading && !billing.isError && !billing.data?.invoices.length && (
                            <p className="text-sm text-muted-foreground">No school invoices yet.</p>
                          )}
                          {billing.data?.invoices.map((invoice) => {
                            const checkoutExpired = new Date(invoice.expires_at).getTime() <= Date.now();
                            return (
                              <div key={invoice.id} className="flex flex-col gap-3 rounded-md border p-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className="text-sm">
                                  <p className="font-medium">
                                    {SCHOOL_PLANS[invoice.plan].name} · ₦{Number(invoice.total_amount).toLocaleString("en-NG")} · {invoice.status}
                                  </p>
                                  {invoice.term_ends_at && (
                                    <p className="text-muted-foreground">Term ends {new Date(invoice.term_ends_at).toLocaleDateString("en-NG")}</p>
                                  )}
                                  {invoice.discount_percent > 0 && (
                                    <p className="text-muted-foreground">Coupon discount: {invoice.discount_percent}% of base plan</p>
                                  )}
                                </div>
                                {invoice.status === "pending" && (
                                  <div className="flex flex-wrap gap-2">
                                    {invoice.authorization_url && !checkoutExpired && (
                                      <Button size="sm" variant="outline" onClick={() => window.location.assign(invoice.authorization_url!)}>
                                        Resume Paystack
                                      </Button>
                                    )}
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={!checkoutExpired || refreshSchoolInvoice.isPending}
                                      onClick={() => refreshSchoolInvoice.mutate(invoice.id)}
                                    >
                                      Refresh payment status
                                    </Button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </CardContent>
                    </Card>
                    )}

                    {schoolPanel === "performance" && hasActiveSchoolSubscription && (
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
                            <p className="text-sm text-destructive">{getSchoolApiErrorMessage(performanceReport.error)}</p>
                            <Button className="mt-2" size="sm" variant="outline" onClick={() => {
                              if (getSchoolAccessIssue(performanceReport.error) === "subscription") setSchoolPanel("billing");
                              else void performanceReport.refetch();
                            }}>
                              {getSchoolAccessIssue(performanceReport.error) === "subscription" ? "Manage billing" : "Try again"}
                            </Button>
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
                            <p className="text-sm text-destructive">{getSchoolApiErrorMessage(performanceReport.error)}</p>
                            <Button className="mt-2" size="sm" variant="outline" onClick={() => {
                              if (getSchoolAccessIssue(performanceReport.error) === "subscription") setSchoolPanel("billing");
                              else void performanceReport.fetchNextPage();
                            }}>
                              {getSchoolAccessIssue(performanceReport.error) === "subscription" ? "Manage billing" : "Try again"}
                            </Button>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                    )}

                    {schoolPanel === "members" && hasActiveSchoolSubscription && (
                    <Card>
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2"><Users className="h-5 w-5" />School members</CardTitle>
                        <CardDescription>
                          Add members and explicitly assign student seats from the school’s paid capacity. Students are never charged; CSV roster uploads do not assign seats.
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        {members.isLoading ? <p className="text-sm text-muted-foreground">Loading members…</p> : null}
                        {members.isError ? (
                          <div>
                            <p className="text-sm text-destructive">{getSchoolApiErrorMessage(members.error)}</p>
                            <Button className="mt-2" size="sm" variant="outline" onClick={() => {
                              if (getSchoolAccessIssue(members.error) === "subscription") setSchoolPanel("billing");
                              else void members.refetch();
                            }}>
                              {getSchoolAccessIssue(members.error) === "subscription" ? "Manage billing" : "Try again"}
                            </Button>
                          </div>
                        ) : null}
                        {members.data?.map((member) => (
                          <div key={member.userId} className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0">
                              <p className="truncate font-medium">{member.fullName}</p>
                              <p className="truncate text-sm text-muted-foreground">{member.email} · {member.role.replace("_", " ")}</p>
                              {member.role === "student" && (
                                <p className="mt-1 text-xs text-muted-foreground">
                                  {member.hasStudentSeat ? "School-funded student seat assigned" : "No student seat assigned"}
                                </p>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {member.role === "student" && (
                                member.hasStudentSeat ? (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={revokeStudentSeat.isPending}
                                    onClick={() => {
                                      if (!window.confirm(`Revoke ${member.fullName}’s student seat? This removes class access and starts the private-course access grace period.`)) return;
                                      revokeStudentSeat.mutate(member.userId);
                                    }}
                                  >
                                    {revokeStudentSeat.isPending ? "Revoking…" : "Revoke seat"}
                                  </Button>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={assignStudentSeat.isPending}
                                    onClick={() => assignStudentSeat.mutate(member.userId)}
                                  >
                                    {assignStudentSeat.isPending ? "Assigning…" : "Assign student seat"}
                                  </Button>
                                )
                              )}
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
                          </div>
                        ))}
                      </CardContent>
                    </Card>
                    )}

                    {schoolPanel === "invitations" && hasActiveSchoolSubscription && (
                    <>
                    <Card>
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2"><UserPlus className="h-5 w-5" />Invite a member</CardTitle>
                        <CardDescription>Create a one-time email-bound invitation link. The invited person must sign in using that email to accept.</CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <Button disabled={!inviteEmail.trim() || createInvitation.isPending} onClick={() => createInvitation.mutate()}>
                          {createInvitation.isPending ? "Creating invitation…" : "Create invitation"}
                        </Button>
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

                    {(schoolPanel === "members" || schoolPanel === "invitations" || schoolPanel === "performance") && !hasActiveSchoolSubscription && (
                      <Card>
                        <CardHeader>
                          <CardTitle>
                            {billing.isLoading ? "Checking school subscription"
                              : billing.isError ? "Could not verify school subscription"
                                : "Renew the school subscription to continue"}
                          </CardTitle>
                          <CardDescription>
                            {billing.isLoading
                              ? "Please wait while we check the current school term."
                              : billing.isError
                                ? "Membership and performance access is temporarily unavailable until the school term can be verified."
                                : "School members, invitations, and performance reports are available while the school has an active term."}
                          </CardDescription>
                        </CardHeader>
                        <CardContent>
                          {billing.isError
                            ? <Button type="button" variant="outline" onClick={() => billing.refetch()}>Try again</Button>
                            : <Button type="button" disabled={billing.isLoading} onClick={() => setSchoolPanel("billing")}>Open billing</Button>}
                        </CardContent>
                      </Card>
                    )}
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
