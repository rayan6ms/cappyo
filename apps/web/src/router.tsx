import { createRouter, defineRoutes } from "@solidjs/router";
import { lazy } from "solid-js";
import { AboutPage } from "./pages/AboutPage";
import { HomePage } from "./pages/HomePage";
import { NotFoundPage } from "./pages/NotFoundPage";

declare module "@solidjs/router" {
  interface RouteInfo {
    title?: string;
    chrome?: "default" | "minimal";
  }
}

const CoursePage = lazy(() => import("./pages/CoursePage"));
const LessonPage = lazy(() => import("./pages/LessonPage"));
const AccountPage = lazy(() => import("./pages/AccountPage"));
const ProgressPage = lazy(() => import("./pages/ProgressPage"));
const LabPage = lazy(() => import("./pages/LabPage"));
const DesignSystemPage = lazy(() => import("./pages/DesignSystemPage"));

export const appRoutes = defineRoutes([
  {
    path: "/",
    component: HomePage,
    info: { title: "Início | Cappyo" },
  },
  {
    path: "/cursos/:courseId",
    component: CoursePage,
    info: { title: "Trilha | Cappyo" },
  },
  {
    path: "/cursos/:courseId/licoes/:lessonId",
    component: LessonPage,
    info: { title: "Lição | Cappyo", chrome: "minimal" },
  },
  {
    path: "/progresso",
    component: ProgressPage,
    info: { title: "Meu progresso | Cappyo" },
  },
  {
    path: "/laboratorio",
    component: LabPage,
    info: { title: "Laboratório de SQL | Cappyo" },
  },
  {
    path: "/conta",
    component: AccountPage,
    info: { title: "Conta | Cappyo" },
  },
  {
    path: "/auth",
    component: AccountPage,
    info: { title: "Conta | Cappyo" },
  },
  {
    path: "/design-system",
    component: DesignSystemPage,
    info: { title: "Design System | Cappyo" },
  },
  {
    path: "/sobre",
    component: AboutPage,
    info: { title: "Sobre o Cappyo | Cappyo" },
  },
  {
    path: "*404",
    component: NotFoundPage,
    info: { title: "Página não encontrada | Cappyo" },
  },
]);

export const Router = createRouter({
  routes: appRoutes,
});

export const { paths } = Router;
