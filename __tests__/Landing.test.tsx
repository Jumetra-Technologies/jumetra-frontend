import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { HeroBoard } from "@/components/landing/HeroBoard";
import { HybridSwitch } from "@/components/landing/HybridSwitch";
import { LandingPage } from "@/components/landing/LandingPage";
import { NAV_ITEMS } from "@/components/layout/nav-items";
import { DOC_PAGES } from "@/lib/learning/doc-pages";
import { shortName } from "@kiungo/core/lab/session";
import { PARTS } from "@kiungo/core/parts";
import { COUNTS, FOOTER, HERO, HYBRID, LEARN, LIBRARY, SEO, SIMULATE, structuredData } from "@/lib/landing/content";
import { ARTICLES, DOC_CATEGORIES, FAQ_ITEMS, MODULES, getArticle, getModule } from "@/lib/learning";
import { DEVELOPER_EMAILS, LEGAL_DOCUMENTS, getLegalDocument } from "@/lib/legal/content";
import { ContentRenderer } from "@/components/learning/ContentRenderer";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

const STATIC_ROUTES = new Set([...NAV_ITEMS.map((item) => item.href), ...DOC_PAGES.map((page) => page.href), "/legal"]);

/** True when an internal href points at a page or anchor that exists. */
export function routeExists(href: string): boolean {
  if (/^https?:\/\//.test(href)) return true;
  if (/^mailto:[^@\s]+@[^@\s]+$/.test(href)) return true;
  const [path, fragment] = href.split("#");
  if (path === "/learn" && fragment) return fragment === "faq" || FAQ_ITEMS.some((item) => `faq-${item.id}` === fragment);
  if (STATIC_ROUTES.has(path)) return true;
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "docs" && parts.length === 2) return DOC_CATEGORIES.some((category) => category.id === parts[1]);
  if (parts[0] === "docs" && parts.length === 3) return Boolean(getArticle(parts[1], parts[2]));
  if (parts[0] === "learn" && parts.length === 2) return Boolean(getModule(parts[1]));
  if (parts[0] === "legal" && parts.length === 2) return Boolean(getLegalDocument(parts[1]));
  return false;
}

describe("landing copy", () => {
  it("keeps the search title and description within limits", () => {
    expect(SEO.title.length).toBeLessThanOrEqual(60);
    expect(SEO.description.length).toBeLessThanOrEqual(160);
    expect(SEO.title).toMatch(/Arduino/);
  });

  it("counts parts and modules from the code, not by hand", () => {
    expect(COUNTS.parts).toBe(PARTS.length);
    expect(COUNTS.boards).toBe(PARTS.filter((part) => part.group === "boards").length);
    expect(COUNTS.modules).toBe(MODULES.length);
    expect(COUNTS.articles).toBe(ARTICLES.length);
    expect(LEARN.body).toContain(`${MODULES.length} short modules`);
    expect(LIBRARY.body).toContain(`${COUNTS.parts} parts`);
  });

  it("links every call to action and footer link to a page that exists", () => {
    const hrefs = [
      HERO.primary.href,
      HERO.secondary.href,
      SIMULATE.cta.href,
      LEARN.cta.href,
      LIBRARY.cta.href,
      HYBRID.cta.href,
      HYBRID.secondary.href,
      ...FOOTER.columns.flatMap((column) => column.links.map((link) => link.href)),
    ];
    expect(hrefs.filter((href) => !routeExists(href))).toEqual([]);
  });

  it("names the four story actions the way the brief asked", () => {
    expect(HERO.primary.label).toBe("Build a robot now");
    expect(LEARN.cta.href).toBe("/learn");
    expect(LIBRARY.cta.href).toBe("/components");
    expect(FOOTER.columns.map((column) => column.title)).toEqual(["Product", "Learn", "Legal", "About"]);
  });

  it("describes the app for search engines without inventing a site address", () => {
    const data = structuredData();
    expect(data["@type"]).toBe("SoftwareApplication");
    expect(data).not.toHaveProperty("url");
    expect(structuredData("https://example.test").url).toBe("https://example.test");
    expect(data.offers.price).toBe("0");
  });
});

describe("legal documents", () => {
  it("has unique slugs, a summary, headings and a way to get in touch", () => {
    const slugs = LEGAL_DOCUMENTS.map((document) => document.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs).toEqual(["terms", "user-agreement", "acceptable-use", "privacy", "cookies"]);
    for (const document of LEGAL_DOCUMENTS) {
      expect(document.summary.length, document.slug).toBeGreaterThan(20);
      expect(document.blocks.some((block) => block.type === "h2"), document.slug).toBe(true);
      expect(document.blocks.some((block) => block.type === "h2" && block.text === "Contact"), document.slug).toBe(true);
      expect(/^\d{4}-\d{2}-\d{2}$/.test(document.revised), document.slug).toBe(true);
    }
  });

  it("links only to pages that exist", () => {
    const pattern = /\[[^\]]+\]\(([^)\s]+)\)/g;
    const broken: string[] = [];
    for (const document of LEGAL_DOCUMENTS) {
      const texts = document.blocks.flatMap((block) => {
        if ("text" in block) return [block.text];
        if ("items" in block) return block.items;
        if (block.type === "table") return block.rows.flat();
        return [];
      });
      for (const text of texts) {
        for (const match of text.matchAll(pattern)) if (!routeExists(match[1])) broken.push(`${document.slug}: ${match[1]}`);
      }
    }
    expect(broken).toEqual([]);
  });

  it("sends questions to the developers by email, not to GitHub", () => {
    expect(DEVELOPER_EMAILS).toEqual(["masdenmanga22@gmail.com", "wakopaul8@gmail.com", "jumabrian3583@gmail.com", "bradr3671@gmail.com"]);
    for (const document of LEGAL_DOCUMENTS) {
      const contact = document.blocks.findIndex((block) => block.type === "h2" && block.text === "Contact");
      const after = document.blocks.slice(contact + 1);
      const list = after.find((block) => block.type === "ul");
      expect(list && "items" in list ? list.items : [], document.slug).toEqual(DEVELOPER_EMAILS.map((email) => `[${email}](mailto:${email})`));
      expect(JSON.stringify(after), document.slug).not.toMatch(/github/i);
    }
  });

  it("renders the developer emails as mail links that open the mail app", () => {
    render(<ContentRenderer blocks={getLegalDocument("privacy")!.blocks} />);
    for (const email of DEVELOPER_EMAILS) {
      const link = screen.getByRole("link", { name: email });
      expect(link).toHaveAttribute("href", `mailto:${email}`);
      expect(link).not.toHaveAttribute("target");
    }
  });

  it("has no section or clause about children or users' age", () => {
    const text = JSON.stringify(LEGAL_DOCUMENTS);
    expect(text).not.toMatch(/\bchild(ren)?\b|under 1[38]|years old|guardian|\bparents?\b|pupils|COPPA/i);
    for (const document of LEGAL_DOCUMENTS) {
      expect(document.blocks.some((block) => block.type === "h2" && block.text === "Children"), document.slug).toBe(false);
    }
  });

  it("lists every browser storage key the app uses in the cookie policy", () => {
    const cookies = getLegalDocument("cookies")!;
    const keys = cookies.blocks.flatMap((block) => (block.type === "table" ? block.rows.map((row) => row[0]) : []));
    // Every key the code writes, local and session storage. Old keys that are only cleared (hhip.lab:v1, hhip-robotics-workspace:v1) aren't listed.
    for (const key of ["hhip-auth-session", "kiungo.lab:v2:", "hhip-learning-progress:v1", "hhip-lab-sound", "kiungo-diagnostics", "hhip-theme", "hhip-sidebar-collapsed", "hhip-firmware-studio:v1", "kiungo-system-unlocked"]) {
      expect(keys.some((cell) => cell.includes(key)), key).toBe(true);
    }
  });
});

describe("LandingPage", () => {
  beforeEach(() => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("tells the story in order with one main heading", () => {
    render(<LandingPage />);
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1).toHaveTextContent("You don't need every component to build a robot.");
    const h2s = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
    expect(h2s[0]).toMatch(/simulates all the components/);
    expect(h2s[1]).toMatch(/learning path/);
    expect(h2s[2]).toMatch(/component library/);
    expect(h2s[3]).toMatch(/Plug it in/);
    expect(h2s[4]).toMatch(/take it to your desk/i);
    expect(h2s).toHaveLength(5);
  });

  it("puts a real action under every beat", () => {
    render(<LandingPage />);
    expect(screen.getAllByRole("link", { name: "Build a robot now" })[0]).toHaveAttribute("href", "/laboratory/workspace");
    expect(screen.getByRole("link", { name: "Start the learning path" })).toHaveAttribute("href", "/learn");
    expect(screen.getByRole("link", { name: "Open the component library" })).toHaveAttribute("href", "/components");
    expect(screen.getByRole("link", { name: "See how hybrid works" })).toHaveAttribute("href", "/docs/technical-guides/device-modes");
    // The hybrid beat hands over to the desktop release right below it.
    expect(screen.getByRole("link", { name: "Get the desktop app" })).toHaveAttribute("href", "/#desktop");
    expect(screen.getByTestId("desktop-release")).toHaveAttribute("id", "desktop");
  });

  it("offers one way to log in, at the top, and no second sign-in block further down", () => {
    render(<LandingPage />);
    expect(screen.getAllByRole("button", { name: /log in|sign in|sign up|continue with/i })).toHaveLength(1);
    expect(screen.getByTestId("hero-login")).toHaveTextContent("Log in");
    expect(screen.queryByTestId("google-signin")).toBeNull();
    expect(screen.queryByTestId("github-signin")).toBeNull();
    expect(screen.queryByTestId("signup")).toBeNull();
  });

  it("shows live simulated readings and the learning path stages", () => {
    render(<LandingPage />);
    const parts = screen.getByTestId("live-parts");
    expect(within(parts).getByText("DHT11, simulated")).toBeInTheDocument();
    expect(within(parts).getByText("HC-SR04, simulated")).toBeInTheDocument();
    expect(within(parts).getByText("Servo, simulated")).toBeInTheDocument();
    const stages = screen.getByRole("list", { name: "Learning path stages" });
    expect(within(stages).getAllByRole("link")).toHaveLength(5);
    expect(within(stages).getByRole("link", { name: /Foundations/ })).toHaveAttribute("href", "/learn/getting-started-with-kiungo");
  });

  it("lists every part in the library section", () => {
    render(<LandingPage />);
    const list = screen.getByTestId("parts-list");
    expect(within(list).getAllByRole("link")).toHaveLength(PARTS.length);
    for (const part of PARTS) expect(within(list).getAllByText(shortName(part.id)).length).toBeGreaterThan(0);
    expect(within(list).getByRole("link", { name: "DHT11" })).toHaveAttribute("href", "/docs/hardware-knowledge/dht11");
    expect(within(list).getByRole("link", { name: "TB6612FNG" })).toHaveAttribute("href", "/components?part=tb6612fng");
  });

  it("has a footer with the legal documents and the trademark note", () => {
    render(<LandingPage />);
    const footer = screen.getByTestId("site-footer");
    for (const label of ["Terms of Service", "User Agreement", "Acceptable Use Policy", "Privacy Policy", "Cookie Policy"]) {
      expect(within(footer).getByRole("link", { name: label })).toHaveAttribute("href", expect.stringMatching(/^\/legal\//));
    }
    expect(within(footer).getByText(/Arduino is a trademark/)).toBeInTheDocument();
    expect(within(footer).getByRole("link", { name: "GitHub" })).toHaveAttribute("target", "_blank");
  });

  it("puts the description in a band above the four link columns, on the same grid", () => {
    render(<LandingPage />);
    const about = screen.getByTestId("footer-about");
    const links = screen.getByTestId("footer-links");
    expect(about.compareDocumentPosition(links) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(about).getByText(FOOTER.about)).toHaveClass("md:col-span-3");
    expect(about).toHaveClass("md:grid-cols-4");
    expect(links).toHaveClass("md:grid-cols-4");
    expect(within(links).getAllByRole("navigation").map((n) => n.getAttribute("aria-label"))).toEqual(["Product", "Learn", "Legal", "About"]);
  });
});

describe("HeroBoard", () => {
  it("shows the real Uno still, without the old Blink switch or its description (more in HeroBoard.test.tsx)", () => {
    render(<HeroBoard />);
    expect(screen.getByTestId("hero-board")).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: /Run Blink/ })).toBeNull();
    expect(screen.queryByText(/drawn to scale/)).toBeNull();
  });
});

describe("HybridSwitch", () => {
  it("explains each device mode as it is chosen", () => {
    render(<HybridSwitch />);
    expect(screen.getByRole("radio", { name: "Hybrid" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText(/real board on the bench/)).toBeInTheDocument();
    act(() => {
      fireEvent.click(screen.getByRole("radio", { name: "Virtual" }));
    });
    expect(screen.getByText(/Everything runs in the simulator/)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Virtual mode/ })).toBeInTheDocument();
  });
});
