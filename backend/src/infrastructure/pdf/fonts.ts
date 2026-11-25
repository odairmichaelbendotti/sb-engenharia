import { PDF_FONT_CSS, PDF_FOOTER_FONT_CSS } from '../../generated/pdf-fonts.js';

// Fontes incorporadas no build: sem leitura dinâmica do node_modules no runtime.
export function embeddedFontFaces(): string { return PDF_FONT_CSS; }
export function embeddedFooterFontFace(): string { return PDF_FOOTER_FONT_CSS; }
