export const json = (value: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }],
});
export const readOnly = { readOnlyHint: true, openWorldHint: false };
