import assert from "node:assert/strict";
import test from "node:test";
import { createSourceLoader } from "./support/load-source.mjs";

for (const app of ["core", "dentistry"]) {
  test(`${app}: el servidor inserta el tema una sola vez antes del contenido`, () => {
    const font = { variable: "font" };
    let flush;
    const load = createSourceLoader({
      "./fonts": { inter: font, workSans: font, dmMono: font },
      "next/font/google": { Inter: () => font, Work_Sans: () => font, DM_Mono: () => font },
      "next/navigation": { useServerInsertedHTML: (callback) => { flush = callback; } },
      react: { useRef: (current) => ({ current }) },
      "./globals.css": {},
      "@app/ui/theme": { THEME_INIT_SCRIPT: "init()" },
      "@app/ui/theme-decorations": { ThemeDecorations: () => null },
      "@/features/dev-auth/components/DevPersonaSwitcherServer": { DevPersonaSwitcherServer: () => null },
    });
    const { default: RootLayout } = load(`../../${app}/frontend/src/app/layout.tsx`);
    const html = RootLayout({ children: "contenido" });
    const elements = [html.props.children].flat();
    assert.ok(elements.every(({ type }) => type === "head" || type === "body"));
    const body = elements.find(({ type }) => type === "body");
    const [initializer, content] = body.props.children;
    assert.equal(initializer.type(), null);
    const script = flush();
    assert.equal(script.type, "script");
    assert.equal(flush(), null);
    assert.equal(script.props.dangerouslySetInnerHTML.__html, "init()");
    assert.equal(content, "contenido");
  });
}
