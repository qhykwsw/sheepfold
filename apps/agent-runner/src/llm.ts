import { chatgptFile, chatgptLogin } from '@sheepfold/llm';
import { CommandError } from './commands';

const LOGIN_PORT = 1455;

export async function llmLogin(progress: (line: string) => void): Promise<string> {
  const file = chatgptFile();
  if (!file) throw new CommandError('没有配置 LLM_CHATGPT_FILE（ChatGPT 登录文件的路径）');
  await chatgptLogin(file, {
    port: LOGIN_PORT,
    show: (url) => progress(`在浏览器里打开下面的地址，登录并允许使用套餐额度：\n\n${url.href}\n`),
  });
  return `已登录，写进 ${file}`;
}
