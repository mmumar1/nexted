import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  Menu,
  X,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import Login from "@/pages/login";
import Register from "@/pages/register";
import { PAYMENT_PLANS } from "@shared/payment-plans";
import { useAuth } from "@/lib/auth-context";
import { isStaffRole } from "@/lib/auth-utils";
import { WhatsAppFloat } from "@/components/whatsapp-float";

const brand = {
  teal: "#20A99A",
  navy: "#17243B",
  orange: "#FFA500",
  background: "#F3F9F9",
};

const learningPaths = [
  {
    label: "SENIOR SECONDARY",
    title: "High School",
    detail:
      "Strengthen your understanding with lessons and practice for your secondary school journey.",
    accent: brand.teal,
  },
  {
    label: "UNIVERSITY",
    title: "Learn beyond school",
    detail:
      "Explore university-level learning opportunities and build confidence in your studies.",
    accent: brand.orange,
  },
  {
    label: "PROFESSIONAL",
    title: "Grow your expertise",
    detail:
      "Develop knowledge and practical skills through professional learning opportunities.",
    accent: "#38679D",
  },
];

const testimonials = [
  {
    initials: "KA",
    name: "Khadijah Anas",
    detail: "SS1 Student | Physics",
    quote: "Physics was one of the subjects I struggled with, but Learnpedia has helped me understand it better. I particularly appreciate the lesson explanations and the opportunity to study independently and revisit lessons whenever I need to.",
  },
  {
    initials: "A",
    name: "Aminu",
    detail: "SS1 Student | Science and Mathematics",
    quote: "I sometimes struggled to understand difficult topics and remember what I had studied, especially in Science, Mathematics and Chemistry. Learnpedia's explanations and examples have made these topics easier to understand. I also like being able to learn at my own pace.",
  },
  {
    initials: "S",
    name: "Salmerh",
    detail: "SS3 Student | Independent Learning",
    quote: "Studying on my own used to be confusing and sometimes boring, which made me rely on cramming. Learnpedia's simple explanations and step-by-step examples have helped me understand topics instead of just memorising them. The learning experience is also less stressful. I recommend Learnpedia 100%!",
  },
  {
    initials: "A",
    name: "Arabie",
    detail: "Chemistry Graduate | Platform Review",
    quote: "It was amazing, seriously. I can't even differentiate between this Learnpedia and Coursera.",
    summary: "Arabie appreciated the video tutorials, audio lessons, HD video quality, clear sound and easy-to-understand interface.",
    closingQuote: "Thank you, keep it up and I wish you all the best. That's a great milestone.",
  },
  {
    initials: "N",
    name: "Nura",
    detail: "Pharmacy Student",
    quote: "It will actually be a stepping stone for most local communities and villages that lack quality teachers.",
  },
];

const pricingPlans = [
  {
    name: "Monthly",
    price: `₦${PAYMENT_PLANS.monthly.amount.toLocaleString("en-NG")}`,
    cadence: "/month",
    description: "Full learning access for one month.",
    highlight: false,
    badge: "Flexible",
    features: [
      "Unlocks all courses",
      "All learning packs included",
      "Progress tracking",
      "Access for 1 month",
    ],
  },
  {
    name: "Yearly",
    price: `₦${PAYMENT_PLANS.yearly.amount.toLocaleString("en-NG")}`,
    cadence: "/year",
    description: "A full year of learning at our best value.",
    highlight: true,
    badge: "Save 58%",
    features: [
      "Unlocks all courses",
      "All learning packs included",
      "Access for 1 year",
      "Save ₦7,000 vs monthly",
    ],
  },
];

function Brand() {
  return (
    <Link
      href="/"
      className="inline-flex flex-col rounded-md leading-none"
      aria-label="Learnpedia home"
    >
      <BrandLogo className="h-12 w-auto" />
    </Link>
  );
}

export default function Landing() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authDialogOpen, setAuthDialogOpen] = useState(false);

  useEffect(() => {
    if (user) setLocation(isStaffRole(user.role) ? "/admin" : "/dashboard");
  }, [user, setLocation]);

  if (user) return null;

  return (
    <main className="min-h-screen" style={{ backgroundColor: brand.background, color: brand.navy }}>
      <Dialog open={authDialogOpen} onOpenChange={setAuthDialogOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-2xl overflow-hidden rounded-2xl border-white/70 bg-white p-0 shadow-[0_28px_90px_rgba(23,36,59,0.28)] [&>button]:right-4 [&>button]:top-4 [&>button]:z-20 [&>button]:rounded-full [&>button]:bg-[#F3F9F9] [&>button]:p-2 [&>button]:opacity-80 [&>button]:shadow-sm [&>button]:hover:opacity-100 sm:max-w-2xl">
          <div className="max-h-[calc(100dvh-2rem)] overflow-y-auto px-2 py-3 sm:px-4">
              {authMode === "login" ? (
                <Login
                  inlineModal
                  onClose={() => setAuthDialogOpen(false)}
                  switchToRegister={() => setAuthMode("register")}
                />
              ) : (
                <Register
                  inlineModal
                  onClose={() => setAuthDialogOpen(false)}
                  switchToLogin={() => setAuthMode("login")}
                />
              )}
          </div>
        </DialogContent>
      </Dialog>
      <header className="sticky top-0 z-40 border-b border-[#17243B]/10 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-[76px] max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Brand />

          <nav aria-label="Main navigation" className="hidden items-center gap-9 md:flex">
            <a href="#learning-paths" className="text-sm font-semibold text-[#17243B]/75 transition-colors hover:text-[#20A99A]">
              Learning paths
            </a>
            <a href="#schools" className="text-sm font-semibold text-[#17243B]/75 transition-colors hover:text-[#20A99A]">
              For schools
            </a>
            <a href="#why-learnpedia" className="text-sm font-semibold text-[#17243B]/75 transition-colors hover:text-[#20A99A]">
              Feedback
            </a>
            <Link href="/partners" className="text-sm font-semibold text-[#20A99A] transition-colors hover:text-[#17243B]">
              Partner with us
            </Link>
          </nav>

          <div className="hidden items-center gap-3 sm:flex">
            <Link href="/partners" className="hidden rounded-md px-3 py-2 text-sm font-bold text-[#20A99A] transition-colors hover:bg-[#F3F9F9] sm:inline-flex md:hidden">
              Partner with us
            </Link>
            <button type="button" onClick={() => { setAuthMode("login"); setAuthDialogOpen(true); }} className="rounded-md px-4 py-2 text-sm font-bold transition-colors hover:bg-[#F3F9F9]">
              Log in
            </button>
            <Button type="button" className="h-11 rounded-lg px-5 font-bold text-[#17243B] hover:opacity-90" style={{ backgroundColor: brand.teal }} onClick={() => { setAuthMode("register"); setAuthDialogOpen(true); }}>
              Create account
            </Button>
          </div>

          <div className="flex items-center gap-2 sm:hidden">
            <button type="button" onClick={() => { setAuthMode("login"); setAuthDialogOpen(true); }} className="px-2 py-2 text-sm font-bold">Log in</button>
            <button
              type="button"
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#17243B]/15"
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((open) => !open)}
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav aria-label="Mobile navigation" className="border-t border-[#17243B]/10 bg-white px-4 py-3 sm:hidden">
            <a onClick={() => setMobileMenuOpen(false)} href="#learning-paths" className="block rounded-lg px-3 py-3 text-sm font-semibold hover:bg-[#F3F9F9]">Learning paths</a>
            <a onClick={() => setMobileMenuOpen(false)} href="#why-learnpedia" className="block rounded-lg px-3 py-3 text-sm font-semibold hover:bg-[#F3F9F9]">Feedback</a>
            <a onClick={() => setMobileMenuOpen(false)} href="#schools" className="block rounded-lg px-3 py-3 text-sm font-semibold hover:bg-[#F3F9F9]">For schools</a>
            <Link onClick={() => setMobileMenuOpen(false)} href="/partners" className="block rounded-lg px-3 py-3 text-sm font-semibold text-[#20A99A] hover:bg-[#F3F9F9]">Partner with us</Link>
            <button type="button" onClick={() => { setAuthMode("register"); setAuthDialogOpen(true); setMobileMenuOpen(false); }} className="mt-2 block w-full rounded-lg px-3 py-3 text-left text-sm font-bold text-[#20A99A] hover:bg-[#F3F9F9]">Create account</button>
          </nav>
        )}
      </header>

      <section
        aria-labelledby="hero-heading"
        className="overflow-hidden border-b border-[#17243B]/5 bg-[#F3F9F9]"
      >
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 sm:py-20 lg:grid-cols-[1fr_0.95fr] lg:px-8 lg:py-24">
          <div className="max-w-2xl">
            <h1 id="hero-heading" className="mt-0 text-balance text-4xl font-extrabold leading-[1.08] tracking-tight text-[#17243B] sm:text-5xl lg:text-6xl">
              Learn <span className="text-[#168F83]">Beyond Limits.</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-[#17243B]/70 sm:text-lg sm:leading-8">
              Structured lessons and practice for secondary, university and professional learning, all in one place.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button type="button" size="lg" className="h-12 rounded-lg px-6 font-bold text-white hover:opacity-90" style={{ backgroundColor: brand.teal }} onClick={() => { setAuthMode("register"); setAuthDialogOpen(true); }}>
                Start learning <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
              <Button asChild size="lg" variant="outline" className="h-12 rounded-lg border-[#17243B]/15 bg-white px-6 font-bold text-[#17243B] hover:bg-[#E9F4F3]">
                <a href="#learning-paths">Find your learning path</a>
              </Button>
            </div>
            <p className="mt-4 text-sm text-[#17243B]/55">Create an account to get started. Explore learning at your own pace.</p>
          </div>

          <figure className="mx-auto w-full max-w-[430px]">
            <div className="overflow-hidden rounded-3xl border border-[#17243B]/10 bg-white p-2 shadow-[0_24px_70px_rgba(23,36,59,0.16)] sm:p-3">
              <img
                src="/images/learnpedia-lesson-screen.png"
                alt="A real Learnpedia lesson showing Module 1: Measurement and Units and its explanation."
                className="block h-auto w-full rounded-2xl"
                width="374"
                height="323"
              />
            </div>
            <figcaption className="mt-4 flex flex-wrap items-center justify-between gap-2 px-1 text-sm">
              <span className="font-bold text-[#17243B]">Inside a Learnpedia lesson</span>
              <span className="text-[#17243B]/55">Physics · Module 1</span>
            </figcaption>
          </figure>
        </div>
      </section>

      <section id="learning-paths" className="scroll-mt-24 py-20 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
            <div className="max-w-2xl">
              <p className="text-sm font-extrabold tracking-[0.17em] text-[#20A99A]">LEARNING, FOR EVERY NEXT STEP</p>
              <h2 className="mt-3 text-balance text-3xl font-extrabold tracking-tight text-[#17243B] sm:text-4xl">
                Learning paths
              </h2>
            </div>
            <p className="max-w-lg leading-7 text-[#17243B]/65">
              Whether you are preparing for what comes next at school or building skills for your career, find a path that fits.
            </p>
          </div>

          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {learningPaths.map(({ label, title, detail, accent }) => (
              <article key={label} className="min-h-[270px] rounded-2xl border border-[#17243B]/10 bg-white p-7 shadow-[0_8px_28px_rgba(23,36,59,0.05)] sm:p-8">
                <div className="flex items-center justify-between gap-4">
                  <span className="h-1.5 w-12 rounded-full" style={{ backgroundColor: accent }} aria-hidden="true" />
                  <span className="text-xs font-extrabold tracking-[0.15em] text-[#17243B]/45">{label}</span>
                </div>
                <h3 className="mt-8 text-xl font-bold text-[#17243B]">{title}</h3>
                <p className="mt-3 leading-7 text-[#17243B]/65">{detail}</p>
                <button type="button" onClick={() => { setAuthMode("register"); setAuthDialogOpen(true); }} className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-[#20A99A] hover:text-[#17243B]">
                  Get started <ArrowRight className="h-4 w-4" />
                </button>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="journey-heading" className="border-y border-[#17243B]/5 bg-white py-20 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-extrabold tracking-[0.17em] text-[#20A99A]">A CLEAR LEARNING FLOW</p>
            <h2 id="journey-heading" className="mt-3 text-balance text-3xl font-extrabold tracking-tight text-[#17243B] sm:text-4xl">
              Move from a new topic to confident practice.
            </h2>
          </div>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {[
              { number: "01", title: "Choose a course", detail: "Find learning that matches your current goals." },
              { number: "02", title: "Work through a lesson", detail: "Study concepts in a structured sequence." },
              { number: "03", title: "Practise and review", detail: "Use questions to revisit what you have learned." },
            ].map((step) => (
              <article key={step.number} className="rounded-2xl bg-[#F3F9F9] p-6 sm:p-7">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-sm font-extrabold text-[#168F83] shadow-sm">{step.number}</span>
                <h3 className="mt-5 text-lg font-extrabold text-[#17243B]">{step.title}</h3>
                <p className="mt-2 leading-7 text-[#17243B]/65">{step.detail}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="schools" className="scroll-mt-24 py-20 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid items-center gap-12 lg:grid-cols-[0.85fr_1.15fr]">
            <div>
              <p className="text-sm font-extrabold tracking-[0.17em] text-[#20A99A]">FOR SCHOOLS</p>
              <h2 className="mt-3 text-balance text-3xl font-extrabold leading-tight text-[#17243B] sm:text-4xl">
                Your school’s learning. Shared with your classes.
              </h2>
              <p className="mt-5 text-base leading-8 text-[#17243B]/70">
                Partner schools can share school learning resources with their students. School materials stay distinct from public Learnpedia courses and individual subscriptions.
              </p>
              <Button asChild className="mt-7 h-12 rounded-lg px-6 font-bold text-white hover:opacity-90" style={{ backgroundColor: brand.navy }}>
                <Link href="/partners">Explore school partnerships <ArrowRight className="ml-2 h-4 w-4" /></Link>
              </Button>
            </div>

            <div className="relative overflow-hidden rounded-3xl bg-[#17243B] p-8 text-white shadow-[0_18px_55px_rgba(23,36,59,0.16)] sm:p-10">
              <div className="absolute right-0 top-0 h-2 w-2/5 bg-[#FFA500]" aria-hidden="true" />
              <p className="text-sm font-extrabold tracking-[0.17em] text-[#63D3C5]">SCHOOL LEARNING</p>
              <p className="mt-5 max-w-xl text-2xl font-extrabold leading-snug sm:text-3xl">
                Created by the school. Shared with its students.
              </p>
              <p className="mt-4 max-w-xl leading-7 text-white/75">
                A partner school’s courses and resources are for its own students, separate from public Learnpedia courses.
              </p>
              <div className="mt-8 grid gap-4 border-t border-white/15 pt-6 sm:grid-cols-3">
                <p className="text-sm font-semibold leading-6">School-owned learning</p>
                <p className="text-sm font-semibold leading-6">Shared with the right classes</p>
                <p className="text-sm font-semibold leading-6">Separate from public courses</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="organization-partnership-heading" className="border-y border-[#17243B]/5 bg-white py-16 sm:py-20">
        <div className="mx-auto grid max-w-7xl gap-7 px-4 sm:px-6 md:grid-cols-[1fr_auto] md:items-center lg:px-8">
          <div className="max-w-3xl">
            <p className="text-sm font-extrabold tracking-[0.17em] text-[#20A99A]">FOR ORGANIZATIONS</p>
            <h2 id="organization-partnership-heading" className="mt-3 text-balance text-2xl font-extrabold leading-tight text-[#17243B] sm:text-3xl">
              Explore an education partnership with Learnpedia.
            </h2>
            <p className="mt-3 leading-7 text-[#17243B]/65">
              We welcome conversations with organizations interested in learning initiatives. Organization workspaces and dashboards are not currently offered.
            </p>
          </div>
          <Button asChild variant="outline" className="h-12 rounded-lg border-[#20A99A]/40 bg-white px-6 font-bold text-[#167A70] hover:bg-[#E5F5F2]">
            <Link href="/partners">Discuss a partnership <ArrowRight className="ml-2 h-4 w-4" /></Link>
          </Button>
        </div>
      </section>

      <section id="why-learnpedia" className="scroll-mt-24 py-20 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="mt-3 text-balance text-3xl font-extrabold tracking-tight text-[#17243B] sm:text-4xl">
              What People Say About Learnpedia
            </h2>
            <p className="mt-4 leading-7 text-[#17243B]/65">
              Discover how students, graduates and other learners experience Learnpedia and how we are making learning more accessible.
            </p>
          </div>

          <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {testimonials.map((testimonial) => (
              <article key={testimonial.name} className="rounded-2xl border border-[#17243B]/10 bg-white p-6 shadow-[0_8px_28px_rgba(23,36,59,0.05)]">
                <div className="flex items-center gap-3">
                  <div aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#20A99A] text-sm font-extrabold text-white">
                    {testimonial.initials}
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#17243B]">{testimonial.name}</h3>
                    <p className="text-xs text-[#17243B]/60">{testimonial.detail}</p>
                  </div>
                </div>
                <blockquote className="mt-5 text-sm font-medium leading-7 text-[#17243B]/80">
                  “{testimonial.quote}”
                </blockquote>
                {testimonial.summary && <p className="mt-4 text-sm leading-6 text-[#17243B]/65">{testimonial.summary}</p>}
                {testimonial.closingQuote && (
                  <blockquote className="mt-4 border-l-2 border-[#20A99A] pl-3 text-sm leading-6 text-[#17243B]/75">
                    “{testimonial.closingQuote}”
                  </blockquote>
                )}
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="px-4 pb-20 sm:px-6 sm:pb-24 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-7 rounded-3xl bg-[#17243B] px-7 py-10 text-white sm:px-12 sm:py-12 md:flex-row md:items-center">
          <div className="max-w-2xl">
            <p className="text-sm font-extrabold tracking-[0.17em] text-[#FFA500]">YOUR NEXT CHAPTER STARTS HERE</p>
            <h2 className="mt-3 text-balance text-3xl font-extrabold leading-tight sm:text-4xl">
              Make learning part of where you are going.
            </h2>
            <p className="mt-3 leading-7 text-white/70">Create your Learnpedia account and find a learning path that fits your ambitions.</p>
          </div>
          <Button type="button" size="lg" className="h-12 shrink-0 rounded-lg px-6 font-bold text-[#17243B] hover:opacity-90" style={{ backgroundColor: brand.orange }} onClick={() => { setAuthMode("register"); setAuthDialogOpen(true); }}>
            Create your account <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        </div>
      </section>

      <section aria-labelledby="pricing-heading" className="bg-white py-20 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-extrabold tracking-[0.17em] text-[#20A99A]">PRICING</p>
            <h2 id="pricing-heading" className="mt-3 text-balance text-3xl font-extrabold tracking-tight text-[#17243B] sm:text-4xl">
              Pick a plan that keeps your learning moving.
            </h2>
          </div>

          <div className="mt-12 grid gap-6 lg:grid-cols-2">
            {pricingPlans.map(({ name, price, cadence, description, highlight, badge, features }) => (
              <article
                key={name}
                className={`rounded-3xl border p-7 sm:p-8 ${highlight ? "border-[#20A99A] bg-[#17243B] text-white shadow-[0_18px_50px_rgba(23,36,59,0.12)]" : "border-[#17243B]/10 bg-[#F3F9F9] text-[#17243B]"}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-2xl font-extrabold">{name}</h3>
                  <span className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.12em] ${highlight ? "bg-[#FFA500] text-[#17243B]" : "bg-white text-[#17243B]"}`}>
                    {badge}
                  </span>
                </div>
                <div className="mt-6 flex items-end gap-2">
                  <span className="text-4xl font-black tracking-tight sm:text-5xl">{price}</span>
                  <span className={`pb-1 text-sm font-semibold ${highlight ? "text-white/75" : "text-[#17243B]/60"}`}>{cadence}</span>
                </div>
                <p className={`mt-4 text-base leading-7 ${highlight ? "text-white/75" : "text-[#17243B]/65"}`}>{description}</p>

                <ul className="mt-7 space-y-4">
                  {features.map((feature) => (
                    <li key={feature} className="flex items-start gap-3 text-sm font-medium">
                      <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${highlight ? "bg-[#20A99A]/20 text-[#20A99A]" : "bg-[#20A99A]/10 text-[#20A99A]"}`}>
                        <Check className="h-3.5 w-3.5" />
                      </span>
                      <span className={highlight ? "text-white/85" : "text-[#17243B]/75"}>{feature}</span>
                    </li>
                  ))}
                </ul>

                <Button type="button" className={`mt-8 h-12 rounded-lg px-6 font-bold ${highlight ? "text-[#17243B] hover:opacity-90" : "text-white hover:opacity-90"}`} style={highlight ? { backgroundColor: brand.orange } : { backgroundColor: brand.navy }} onClick={() => { setAuthMode("register"); setAuthDialogOpen(true); }}>
                  Choose {name}
                </Button>
              </article>
            ))}
          </div>
        </div>
      </section>

      <footer className="bg-white">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
          <div className="grid gap-10 border-b border-[#17243B]/10 pb-10 sm:grid-cols-2 lg:grid-cols-[1.4fr_0.8fr_0.8fr_1fr]">
            <div className="max-w-sm">
              <Brand />
              <p className="mt-4 text-sm leading-6 text-[#17243B]/60">
                Learning opportunities for Senior Secondary School, university, and professional learners.
              </p>
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-[#17243B]">Explore</h3>
              <ul className="mt-4 space-y-3 text-sm text-[#17243B]/65">
                <li><a href="#learning-paths" className="hover:text-[#20A99A]">Learning paths</a></li>
                <li><a href="#journey-heading" className="hover:text-[#20A99A]">How learning works</a></li>
                <li><a href="#schools" className="hover:text-[#20A99A]">For schools</a></li>
                <li><a href="#why-learnpedia" className="hover:text-[#20A99A]">Student stories</a></li>
              </ul>
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-[#17243B]">Your account</h3>
              <ul className="mt-4 space-y-3 text-sm text-[#17243B]/65">
                <li><button type="button" onClick={() => { setAuthMode("login"); setAuthDialogOpen(true); }} className="hover:text-[#20A99A]">Log in</button></li>
                <li><button type="button" onClick={() => { setAuthMode("register"); setAuthDialogOpen(true); }} className="hover:text-[#20A99A]">Create an account</button></li>
              </ul>
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-[#17243B]">Need help?</h3>
              <p className="mt-4 text-sm leading-6 text-[#17243B]/65">Questions about learning with us? Get in touch.</p>
              <a href="https://wa.me/2349030578183?text=Hello%2C%20I%20would%20like%20to%20know%20more%20about%20Learnpedia." target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-2 text-sm font-bold text-[#20A99A] hover:text-[#17243B]">
                Contact Learnpedia <ArrowRight className="h-4 w-4" />
              </a>
            </div>
          </div>
          <div className="flex flex-col gap-3 pt-6 text-xs text-[#17243B]/50 sm:flex-row sm:items-center sm:justify-between">
            <p>© {new Date().getFullYear()} Learnpedia. All rights reserved.</p>
            <p>Learn with purpose. Grow at every stage.</p>
          </div>
        </div>
      </footer>
      <WhatsAppFloat />
    </main>
  );
}
