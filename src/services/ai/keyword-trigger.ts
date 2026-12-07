export function normalizeKeywordTrigger(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase("es-MX")
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim()
        .replace(/\s+/g, " ");
}

export function keywordTriggerMatches(text: string, normalizedTrigger: string): boolean {
    const normalizedText = normalizeKeywordTrigger(text);
    return Boolean(normalizedText && normalizedTrigger && ` ${normalizedText} `.includes(` ${normalizedTrigger} `));
}
