import { jsonrepair } from 'jsonrepair';

// 模型常把原文的中文引号写成未转义的英文双引号，弄坏 JSON
export const QUOTE_RULE = '中文文本里需要引号时一律用直角引号「」，例如原文的“冰岛”写成「冰岛」。';

export function parseModelJson(content: string): unknown {
  const text = content
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/, '')
    .trim();
  try {
    return JSON.parse(text);
  } catch {
    return JSON.parse(jsonrepair(text));
  }
}
