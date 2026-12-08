import { defineConfig, devices } from '@playwright/test';

/**
 * E2E: sobe a API (servindo o build do front) num banco próprio, já com dados de demonstração.
 * Pré-requisitos: `npm run build` e um PostgreSQL acessível em E2E_DATABASE_URL.
 */
const PORTA = Number(process.env.E2E_PORTA ?? 3100);
const URL = process.env.E2E_URL ?? `http://127.0.0.1:${PORTA}`;
const BANCO = process.env.E2E_DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:5433/abastecimento_e2e';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: URL,
    trace: 'off',
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    // PW_CHROMIUM: caminho de um Chromium já instalado (quando não se usa `npx playwright install`)
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
  projects: [
    { name: 'pixel-7', use: { ...devices['Pixel 7'] }, testIgnore: /reabrir|campos-|cancelar|menu-lateral/ },
    // descritor do iPhone 13 rodando no Chromium (viewport/toque/UA do iPhone)
    { name: 'iphone-13', use: { ...devices['iPhone 13'], browserName: 'chromium' }, testIgnore: /reabrir|campos-|cancelar|menu-lateral/ },
    { name: 'computador', use: { viewport: { width: 1440, height: 900 } }, testMatch: /admin|configuracoes|planilha|responsivo|menu-lateral/ },
    // fecha a noite inteira: roda por último, depois dos demais
    { name: 'fim-de-noite', use: { ...devices['Pixel 7'] }, testMatch: /reabrir|campos-/, dependencies: ['pixel-7', 'iphone-13', 'computador'] },
    // apaga o movimento do dia: o último de todos
    { name: 'cancelar', use: { ...devices['Pixel 7'] }, testMatch: /cancelar/, dependencies: ['fim-de-noite'] },
  ],
  webServer: process.env.E2E_URL
    ? undefined
    : {
        command: 'node e2e/preparar.mjs && node apps/api/dist/server.js',
        url: `${URL}/api/health`,
        reuseExistingServer: false,
        timeout: 120_000,
        env: { DATABASE_URL: BANCO, PORT: String(PORTA), JOBS: 'false', FOTOS_DIR: '/tmp/cbh-e2e-fotos', TZ: 'America/Sao_Paulo', LOG_LEVEL: 'warn' },
      },
});
