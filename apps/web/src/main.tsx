import "@fontsource-variable/nunito/index.css";
import { render } from "@solidjs/web";
import { ShellLayout } from "./components/ShellLayout";
import { Router } from "./router";
import "./styles/app.css";

const root = document.getElementById("app");
if (!root) {
  throw new Error("Elemento raiz #app não encontrado.");
}

render(() => <Router>{(props) => <ShellLayout>{props.children}</ShellLayout>}</Router>, root);
