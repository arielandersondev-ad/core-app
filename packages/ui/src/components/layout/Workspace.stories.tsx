import type { Meta, StoryObj } from "@storybook/react";
import { Icons } from "../ui/Icons";
import { NavigationRail } from "./NavigationRail";

export default {
  title: "Layout/Espacio de trabajo",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export const Dashboard: StoryObj = {
  render: () => (
    <div className="workspace flex h-dvh">
      <div className="hidden md:block">
        <NavigationRail>
          <a href="#agenda" aria-current="page" aria-label="Agenda" className="workspace-link">
            {Icons.calendar}
            <span className="rail-label">Agenda</span>
          </a>
        </NavigationRail>
      </div>
      <main className="workspace-dashboard min-w-0 flex-1 overflow-auto">
        <h1 className="workspace-title">
          12 <span className="text-muted">citas de hoy</span>
        </h1>
        <section className="workspace-panel" id="agenda">
          <h2>Agenda</h2>
          <div className="my-4 h-2 rounded-full bg-surface-subtle">
            <div className="h-full w-1/3 rounded-full bg-primary" />
          </div>
          <p className="text-sm text-muted">4 de 12 citas completadas</p>
        </section>
        <div className="flex flex-wrap gap-2">
          <button className="workspace-action" data-primary>
            {Icons.plus} Nueva cita
          </button>
          <button className="workspace-action">Ver agenda</button>
        </div>
      </main>
    </div>
  ),
};
