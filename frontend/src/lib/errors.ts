import axios from 'axios';
export function errorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    if (error.code === 'ECONNABORTED') return '请求超时，请稍后再试';
    if (!error.response) return '无法连接服务器，请检查网络或后端服务';
    const data = error.response.data;
    return data?.message || data?.error || `请求失败（${error.response.status}）`;
  }
  return error instanceof Error ? error.message : '操作失败，请稍后再试';
}
export function isCancelled(error: unknown) {
  return axios.isCancel(error) || (error instanceof DOMException && error.name === 'AbortError');
}
