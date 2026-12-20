import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { readCatalog, readMedia } from "./catalog.server";
import { validateFilters } from "./catalog";
export const getCatalog = createServerFn({ method: "GET" })
  .inputValidator(
    z.object({
      kind: z.string().default("tv"),
      filters: z
        .object({
          pais: z.string().optional(),
          idioma: z.string().optional(),
          categoria: z.string().optional(),
          subtitulos: z.string().optional(),
          orden: z.string().optional(),
          buscar: z.string().max(512).optional(),
          aqui: z.string().optional(),
        })
        .default({}),
      offset: z.number().int().min(0).default(0),
    }),
  )
  .handler(({ data }) => readCatalog(data.kind, validateFilters(data.filters), data.offset));
export const getMedia = createServerFn({ method: "GET" })
  .inputValidator(z.object({ id: z.string() }))
  .handler(({ data }) => readMedia(data.id));
