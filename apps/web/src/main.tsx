import "@fontsource-variable/nunito/index.css";
import { render } from "@solidjs/web";
import { ShellLayout } from "./components/ShellLayout";
import { fetchLessonByIds } from "./lib/contentClient";
import { Router } from "./router";
import "./styles/app.css";

const lessonMatch = /^\/cursos\/([^/]+)\/licoes\/([^/]+)\/?$/.exec(window.location.pathname);
if (lessonMatch?.[1] && lessonMatch[2]) {
  void fetchLessonByIds(lessonMatch[1], lessonMatch[2]).catch(() => undefined);
  void import("./pages/LessonPage").catch(() => undefined);
}

const root = document.getElementById("app");
if (!root) {
  throw new Error("Elemento raiz #app não encontrado.");
}

render(() => <Router>{(props) => <ShellLayout>{props.children}</ShellLayout>}</Router>, root);
