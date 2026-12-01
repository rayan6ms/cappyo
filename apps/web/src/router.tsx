import { createRouter, defineRoutes } from "@solidjs/router";
import { lazy } from "solid-js";
import { AboutPage } from "./pages/AboutPage";
import { HomePage } from "./pages/HomePage";
import { NotFoundPage } from "./pages/NotFoundPage";

declare module "@solidjs/router" {
  interface RouteInfo {
    title?: string;
  }
}

const CoursePage = lazy(() => import("./pages/CoursePage"));
const LessonPage = lazy(() => import("./pages/LessonPage"));
const AccountPage = lazy(() => import("./pages/AccountPage"));

export const appRoutes = defineRoutes([
  {
    path: "/",
    component: HomePage,
    info: { title: "Início | Cappyo" },
  },
  {
    path: "/cursos/:courseId",
    component: CoursePage,
    info: { title: "Curso | Cappyo" },
  },
  {
    path: "/cursos/:courseId/licoes/:lessonId",
    component: LessonPage,
    info: { title: "Lição | Cappyo" },
  },
  {
    path: "/conta",
    component: AccountPage,
    info: { title: "Conta | Cappyo" },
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
