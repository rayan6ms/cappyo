import type { PublicCatalog, PublicLessonDocument } from "@cappyo/content-build/types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isCatalog(value: unknown): value is PublicCatalog {
  return isRecord(value) && value["schemaVersion"] === 1 && Array.isArray(value["courses"]);
}

function isLessonDocument(value: unknown): value is PublicLessonDocument {
  return (
    isRecord(value) &&
    value["schemaVersion"] === 1 &&
    typeof value["id"] === "string" &&
    typeof value["courseId"] === "string" &&
    Array.isArray(value["exercises"])
  );
}

let catalogPromise: Promise<PublicCatalog> | undefined;
const lessonPromises = new Map<string, Promise<PublicLessonDocument>>();

export async function fetchCatalog(): Promise<PublicCatalog> {
  catalogPromise ??= (async () => {
    const response = await fetch("/content/catalog.json");
    if (!response.ok) {
      throw new Error(`Não foi possível carregar o catálogo (${String(response.status)}).`);
    }
    const data: unknown = await response.json();
    if (!isCatalog(data)) {
      throw new Error("Formato de catálogo inválido.");
    }
    return data;
  })().catch((error: unknown) => {
    catalogPromise = undefined;
    throw error;
  });
  return catalogPromise;
}

export async function fetchLessonByIds(
  courseId: string,
  lessonId: string,
): Promise<PublicLessonDocument> {
  const key = `${courseId}:${lessonId}`;
  const cached = lessonPromises.get(key);
  if (cached) {
    return cached;
  }

  const pending = (async () => {
    const catalog = await fetchCatalog();
    const course = catalog.courses.find((item) => item.id === courseId);
    if (!course) {
      throw new Error(`Curso "${courseId}" não encontrado.`);
    }
    let assetPath: string | undefined;
    for (const mod of course.modules) {
      const found = mod.lessons.find((lesson) => lesson.id === lessonId);
      if (found) {
        assetPath = found.assetPath;
        break;
      }
    }
    if (!assetPath) {
      throw new Error(`Lição "${lessonId}" não encontrada no curso.`);
    }

    const response = await fetch(`/content/${assetPath}`);
    if (!response.ok) {
      throw new Error(`Não foi possível carregar a lição (${String(response.status)}).`);
    }
    const data: unknown = await response.json();
    if (!isLessonDocument(data)) {
      throw new Error("Formato de lição inválido.");
    }
    return data;
  })().catch((error: unknown) => {
    lessonPromises.delete(key);
    throw error;
  });

  lessonPromises.set(key, pending);
  return pending;
}

export async function fetchFixtureText(assetPath: string): Promise<string> {
  const response = await fetch(`/content/${assetPath}`);
  if (!response.ok) {
    throw new Error(`Não foi possível carregar o banco de prática (${String(response.status)}).`);
  }
  return response.text();
}
