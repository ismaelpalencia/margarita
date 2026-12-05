export type CsvCell = string | number | boolean | Date | null | undefined | object;

function formatCell(value: CsvCell): string {
    if (value === null || value === undefined) {
        return "";
    }

    if (value instanceof Date) {
        return value.toISOString();
    }

    if (typeof value === "object") {
        return JSON.stringify(value);
    }

    return String(value);
}

export function escapeCsvCell(value: string): string {
    /**
     * Las comillas CSV no evitan que Excel evalúe una fórmula. Anteponemos
     * un apóstrofo si hay espacios/control al inicio y luego un operador.
     */
    const neutralized = /^[\s\uFEFF]*[=+\-@]/u.test(value);
    const safeValue = neutralized
        ? `'${value}`
        : value;
    const needsQuotes =
        neutralized ||
        /[",\n\r]/.test(safeValue) ||
        safeValue !== safeValue.trim();

    if (!needsQuotes) {
        return safeValue;
    }

    return `"${safeValue.replace(/"/g, '""')}"`;
}

/**
 * Convierte filas en CSV. Incluye BOM para que Excel respete los acentos
 * y las tildes al abrir el archivo.
 */
export function toCsv(
    rows: Array<Record<string, CsvCell>>,
    columns: string[]
): string {
    const lines = [columns.map((column) => escapeCsvCell(column)).join(",")];

    for (const row of rows) {
        lines.push(
            columns
                .map((column) => escapeCsvCell(formatCell(row[column])))
                .join(",")
        );
    }

    return "\uFEFF" + lines.join("\r\n") + "\r\n";
}
