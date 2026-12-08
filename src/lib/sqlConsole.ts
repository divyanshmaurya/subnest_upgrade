/** Another page ("View query") hands the Data page's SQL console a query to load. */
export const CONSOLE_SQL_KEY = 'subnest.console.sql';

export function openInConsole(sql: string) {
  sessionStorage.setItem(CONSOLE_SQL_KEY, sql);
  window.dispatchEvent(new Event('subnest:console-sql'));
}
