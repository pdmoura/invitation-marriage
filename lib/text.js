// Text that arrives from a form is cut to a size, and a cut can land in the middle of an emoji
// (two halves in JavaScript). A half alone is not a character: it is dropped, never shown as "�".
const HALF = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
export const whole = (text) => String(text).replace(HALF, '');
