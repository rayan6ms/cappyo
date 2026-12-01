interface PythonCodeTestCase {
  label: string;
  args: unknown[];
  expected?: unknown;
  expectedError?: string;
  preserveInput?: boolean;
  returnsNewReference?: boolean;
}

export interface PythonRunPayload {
  kind: "code-completion" | "code-writing";
  code: string;
  expected?: unknown;
  functionName?: string;
  tests?: PythonCodeTestCase[];
}

const PYODIDE_VERSION = "314.0.8";
export const PYODIDE_INDEX_PATH = `/pyodide/${PYODIDE_VERSION}/`;

export const PYTHON_HARNESS_SOURCE = `
import ast
import copy
import io
import json
import math
import sys

_MAX_OUTPUT_LINES = 200
_MAX_OUTPUT_CHARS = 16384


class _BoundedStdout(io.TextIOBase):
    def __init__(self):
        self.lines = []
        self._buf = ""
        self._chars = 0
        self.truncated = False

    def write(self, text):
        if not isinstance(text, str):
            text = str(text)
        if self.truncated:
            return len(text)
        remaining = _MAX_OUTPUT_CHARS - self._chars
        if remaining <= 0:
            self.truncated = True
            return len(text)
        chunk = text[:remaining]
        self._chars += len(chunk)
        if len(chunk) < len(text):
            self.truncated = True
        self._buf += chunk
        while "\\n" in self._buf:
            line, self._buf = self._buf.split("\\n", 1)
            if len(self.lines) < _MAX_OUTPUT_LINES:
                self.lines.append(line)
            else:
                self.truncated = True
                self._buf = ""
                break
        return len(text)

    def flush(self):
        pass

    def finalize(self):
        if self._buf and len(self.lines) < _MAX_OUTPUT_LINES:
            self.lines.append(self._buf)
            self._buf = ""
        if self.truncated:
            self.lines.append("... (saída limitada)")
        return self.lines


def _strict_equal(actual, expected):
    if type(actual) is not type(expected):
        return False
    if isinstance(actual, float):
        if math.isnan(actual) and math.isnan(expected):
            return True
        return actual == expected
    if isinstance(actual, list):
        return len(actual) == len(expected) and all(
            _strict_equal(a, b) for a, b in zip(actual, expected)
        )
    if isinstance(actual, dict):
        return (
            len(actual) == len(expected)
            and set(actual.keys()) == set(expected.keys())
            and all(_strict_equal(actual[k], expected[k]) for k in actual)
        )
    return actual == expected


def _collect_container_ids(value, seen=None):
    if seen is None:
        seen = set()
    if isinstance(value, (list, dict, set)):
        obj_id = id(value)
        if obj_id in seen:
            return seen
        seen.add(obj_id)
        if isinstance(value, dict):
            for item in value.values():
                _collect_container_ids(item, seen)
        else:
            for item in value:
                _collect_container_ids(item, seen)
    return seen


def _to_json_safe(value, depth=0):
    if depth > 12:
        return repr(value)
    if value is None or isinstance(value, (bool, int, str)):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else repr(value)
    if isinstance(value, list):
        return [_to_json_safe(item, depth + 1) for item in value]
    if isinstance(value, tuple):
        return [_to_json_safe(item, depth + 1) for item in value]
    if isinstance(value, dict):
        return {str(k): _to_json_safe(v, depth + 1) for k, v in value.items()}
    return repr(value)


def _eval_code_completion(code, expected):
    stdout = _BoundedStdout()
    old_stdout = sys.stdout
    sys.stdout = stdout
    try:
        tree = ast.parse(code, filename="<exercicio>", mode="exec")
        scope = {}
        actual = None
        if tree.body:
            if isinstance(tree.body[-1], ast.Expr):
                last_expr = tree.body.pop()
                if tree.body:
                    exec(compile(tree, "<exercicio>", "exec"), scope)
                expr_ast = ast.Expression(body=last_expr.value)
                ast.fix_missing_locations(expr_ast)
                actual = eval(compile(expr_ast, "<exercicio>", "eval"), scope)
            else:
                exec(compile(tree, "<exercicio>", "exec"), scope)
        passed = _strict_equal(actual, expected)
        return {
            "ok": True,
            "passed": passed,
            "value": _to_json_safe(actual),
            "output": stdout.finalize(),
        }
    except Exception as exc:
        return {
            "ok": False,
            "passed": False,
            "error": f"{type(exc).__name__}: {exc}",
            "output": stdout.finalize(),
        }
    finally:
        sys.stdout = old_stdout


def _eval_code_writing(code, function_name, tests):
    stdout = _BoundedStdout()
    old_stdout = sys.stdout
    sys.stdout = stdout
    case_results = []
    try:
        try:
            compiled = compile(code, "<exercicio>", "exec")
        except SyntaxError as exc:
            return {
                "ok": False,
                "passed": False,
                "error": f"SyntaxError: {exc.msg} (linha {exc.lineno})",
                "output": stdout.finalize(),
                "caseResults": [],
            }

        for tc in tests:
            label = tc.get("label", "Caso de teste")
            raw_args = tc.get("args", [])
            expected_error = tc.get("expectedError")
            preserve_input = bool(tc.get("preserveInput", False))
            returns_new_ref = bool(tc.get("returnsNewReference", False))

            scope = {}
            try:
                exec(compiled, scope)
            except Exception as exc:
                return {
                    "ok": False,
                    "passed": False,
                    "error": f"{type(exc).__name__}: {exc}",
                    "output": stdout.finalize(),
                    "caseResults": case_results,
                }

            fn = scope.get(function_name)
            if not callable(fn):
                return {
                    "ok": False,
                    "passed": False,
                    "error": f'Função "{function_name}" não foi definida.',
                    "output": stdout.finalize(),
                    "caseResults": case_results,
                }

            args = copy.deepcopy(raw_args)
            args_snapshot = copy.deepcopy(args) if preserve_input else None
            input_ids = _collect_container_ids(args) if returns_new_ref else set()

            if expected_error is not None:
                try:
                    actual = fn(*args)
                except Exception as exc:
                    exc_name = type(exc).__name__
                    if exc_name == expected_error:
                        case_results.append({
                            "label": label,
                            "passed": True,
                            "expectedError": expected_error,
                        })
                    else:
                        case_results.append({
                            "label": label,
                            "passed": False,
                            "expectedError": expected_error,
                            "error": f"Esperava {expected_error}, mas ocorreu {exc_name}: {exc}",
                        })
                else:
                    case_results.append({
                        "label": label,
                        "passed": False,
                        "expectedError": expected_error,
                        "actual": _to_json_safe(actual),
                        "error": f"Esperava exceção {expected_error}, mas retornou {repr(actual)}.",
                    })
                continue

            try:
                actual = fn(*args)
            except Exception as exc:
                case_results.append({
                    "label": label,
                    "passed": False,
                    "expected": tc.get("expected"),
                    "error": f"{type(exc).__name__}: {exc}",
                })
                continue

            expected = tc.get("expected")
            if not _strict_equal(actual, expected):
                case_results.append({
                    "label": label,
                    "passed": False,
                    "actual": _to_json_safe(actual),
                    "expected": expected,
                })
                continue

            if preserve_input and not _strict_equal(args, args_snapshot):
                case_results.append({
                    "label": label,
                    "passed": False,
                    "actual": _to_json_safe(actual),
                    "expected": expected,
                    "error": "A função modificou um dos argumentos recebidos.",
                })
                continue

            if returns_new_ref and isinstance(actual, (list, dict, set)) and id(actual) in input_ids:
                case_results.append({
                    "label": label,
                    "passed": False,
                    "actual": _to_json_safe(actual),
                    "expected": expected,
                    "error": "A função deve retornar uma nova coleção, sem reutilizar a referência recebida.",
                })
                continue

            case_results.append({
                "label": label,
                "passed": True,
                "actual": _to_json_safe(actual),
                "expected": expected,
            })

        passed = len(case_results) > 0 and all(item["passed"] for item in case_results)
        return {
            "ok": True,
            "passed": passed,
            "output": stdout.finalize(),
            "caseResults": case_results,
        }
    finally:
        sys.stdout = old_stdout


def _cappyo_run_request(payload_json):
    payload = json.loads(payload_json)
    kind = payload.get("kind")
    code = payload.get("code", "")
    if kind == "code-completion":
        result = _eval_code_completion(code, payload.get("expected"))
    else:
        result = _eval_code_writing(
            code,
            payload.get("functionName", ""),
            payload.get("tests", []),
        )
    return json.dumps(result, ensure_ascii=False)
`;
