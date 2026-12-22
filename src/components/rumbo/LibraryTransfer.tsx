import { useState, type ChangeEvent } from "react";
import { Download, Upload } from "lucide-react";
import { useLibrary } from "./Library";
import {
  LIBRARY_FILE_CAP,
  makeLibraryBackup,
  readLibraryBackup,
  type LibraryBackup,
} from "@/lib/library-backup";

function detail(error: unknown) {
  return error instanceof Error ? error.message : "No se pudo preparar la copia.";
}
export function LibraryTransfer() {
  const library = useLibrary();
  const [backup, setBackup] = useState<LibraryBackup | null>(null);
  const [message, setMessage] = useState("");
  const [reading, setReading] = useState(false);
  const [applyTheme, setApplyTheme] = useState(false);
  const busy = reading || library.importing;
  const download = () => {
    try {
      const text = makeLibraryBackup(
        {
          favorites: library.favorites,
          history: library.history,
          theme: library.theme === "light" ? "light" : "dark",
        },
        library.groups,
      );
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "rumbo-mi-biblioteca.json";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(
        "Copia preparada. Guárdala en un sitio privado; contiene tus preferencias de visionado.",
      );
    } catch (error) {
      setMessage(detail(error));
    }
  };
  const select = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setReading(true);
    setBackup(null);
    setMessage("");
    setApplyTheme(false);
    try {
      if (file.size > LIBRARY_FILE_CAP) throw new Error("El archivo supera el límite de 2 MB.");
      const parsed = readLibraryBackup(await file.text());
      setBackup(parsed);
      setMessage("Copia leída. Revisa las cantidades y confirma si quieres recuperarla.");
    } catch (error) {
      setMessage(detail(error));
    } finally {
      setReading(false);
    }
  };
  const recover = async () => {
    if (!backup || busy || (library.loadFailed && !library.localDurable)) return;
    try {
      const stats = await library.importBackup(backup, applyTheme);
      const skipped = [
        stats.skippedFavorites ? `${stats.skippedFavorites} favoritos` : "",
        stats.skippedHistory ? `${stats.skippedHistory} entradas de historial` : "",
        stats.skippedGroups ? `${stats.skippedGroups} grupos` : "",
        stats.skippedGroupItems ? `${stats.skippedGroupItems} elementos de grupos` : "",
      ].filter(Boolean);
      setBackup(null);
      setApplyTheme(false);
      setMessage(
        `Biblioteca fusionada: ${stats.addedFavorites} favoritos añadidos, ${stats.addedHistory} entradas nuevas, ${stats.updatedHistory} progresos más recientes y ${stats.addedGroups} grupos nuevos.` +
          (skipped.length
            ? ` No cabían ${skipped.join(", ")}. Conserva tu archivo original.`
            : " Se conserva lo que ya tenías."),
      );
    } catch (error) {
      setMessage(detail(error));
    }
  };
  return (
    <details className="featured-section mb-4">
      <summary className="filter-chip cursor-pointer">Copia de mi biblioteca</summary>
      <p className="inline-notice">
        Guarda tus favoritos, historial, progreso, grupos y tema para recuperarlos en otro navegador
        o dirección de RumboTV. No incluye contraseñas ni claves de acceso. La copia contiene
        información personal: no la compartas. Si accedes desde otra web que contiene RumboTV, el
        navegador puede aislar su almacenamiento; conserva el archivo hasta comprobar que tu
        biblioteca permanece al volver a abrirla.
      </p>
      {library.loadFailed && (
        <p className="inline-notice">
          {library.localDurable
            ? "Biblioteca local: descarga o recupera tus preferencias en este navegador. No se modificarán los datos remotos. Conserva una copia privada antes de borrar los datos del navegador."
            : "El navegador impide guardar localmente. Descarga una copia de lo visible; no se puede recuperar de forma duradera hasta que el navegador permita guardar."}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 py-2">
        <button type="button" className="filter-chip" disabled={busy} onClick={download}>
          <Download size={15} aria-hidden /> Descargar biblioteca
        </button>
        <label className="filter-chip cursor-pointer focus-within:ring-2 focus-within:ring-primary">
          <Upload size={15} aria-hidden /> Recuperar biblioteca
          <input
            type="file"
            aria-label="Elegir copia de mi biblioteca"
            className="sr-only peer"
            accept=".json,application/json"
            disabled={busy}
            onChange={(event) => void select(event)}
          />
        </label>
      </div>
      {backup && (
        <div className="inline-notice" aria-label="Copia seleccionada">
          <p>
            La copia contiene {backup.favorites.length}{" "}
            {backup.favorites.length === 1 ? "favorito" : "favoritos"}, {backup.history.length}{" "}
            {backup.history.length === 1 ? "entrada" : "entradas"} de historial y{" "}
            {backup.groups.length} {backup.groups.length === 1 ? "grupo" : "grupos"}.
          </p>
          <p>
            Se añadirán los datos que falten sin borrar los actuales. Para el contenido que
            coincida, prevalece el progreso más reciente. Cierra las demás pestañas de RumboTV antes
            de confirmar.
          </p>
          <label className="flex items-center gap-2 py-2">
            <input
              type="checkbox"
              checked={applyTheme}
              disabled={busy}
              onChange={(event) => setApplyTheme(event.target.checked)}
            />
            Aplicar también el tema de la copia
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="primary-button"
              disabled={busy || (library.loadFailed && !library.localDurable)}
              onClick={() => void recover()}
            >
              {library.importing ? "Fusionando biblioteca…" : "Fusionar con mi biblioteca"}
            </button>
            <button
              type="button"
              className="filter-chip"
              disabled={busy}
              onClick={() => {
                setBackup(null);
                setMessage("Recuperación cancelada. No se modificó tu biblioteca.");
              }}
            >
              Cancelar recuperación
            </button>
          </div>
        </div>
      )}
      <p className="text-xs text-muted-foreground" role="status">
        {message}
      </p>
    </details>
  );
}
