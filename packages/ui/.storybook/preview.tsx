import type { Preview } from "@storybook/react";
import { useEffect } from "react";
import { resolveThemeClasses, THEME_OPTIONS, THEME_LABELS, type ThemePreference } from "../src/theme/theme";
import "../src/styles/tokens.css";

const preview: Preview = {
  parameters: {
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
    layout: "centered",
  },
  globalTypes: {
    theme: {
      name: "Tema",
      description: "Tema de la aplicación",
      defaultValue: "light",
      toolbar: {
        icon: "circlehollow",
        items: THEME_OPTIONS.map((value) => ({ value, title: THEME_LABELS[value] })),
        showName: true,
        dynamicTitle: true,
      },
    },
  },
  decorators: [
    (Story, context) => {
      const theme: ThemePreference = context.globals.theme || "light";

      useEffect(() => {
        const media = window.matchMedia("(prefers-color-scheme: dark)");
        const update = () => {
          for (const [name, active] of Object.entries(resolveThemeClasses(theme, media.matches))) {
            document.documentElement.classList.toggle(name, active);
          }
        };
        update();
        media.addEventListener("change", update);
        return () => media.removeEventListener("change", update);
      }, [theme]);

      if (context.parameters.layout === "fullscreen") return <Story />;
      return (
        <div className="flex min-h-[120px] items-center justify-center rounded-xl bg-background p-6 text-foreground">
          <Story />
        </div>
      );
    },
  ],
};

export default preview;
