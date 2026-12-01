import { createRouter, defineRoutes } from "@solidjs/router";
import { AboutPage } from "./pages/AboutPage";
import { HomePage } from "./pages/HomePage";
import { NotFoundPage } from "./pages/NotFoundPage";

declare module "@solidjs/router" {
  interface RouteInfo {
    title?: string;
  }
}

export const appRoutes = defineRoutes([
  {
    path: "/",
    component: HomePage,
    info: { title: "Início | Cappyo" },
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
