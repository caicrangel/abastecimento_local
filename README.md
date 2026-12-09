# CBH Abastecimento

Controle do **abastecimento noturno da frota** (diesel, ARLA e leitura da roleta) feito pelo celular, na pista, pelos abastecedores — com quadro verde/vermelho da frota, fechamento do movimento, relatórios e configurações. Roda **só na rede local** da garagem, em um servidor com Docker.

O `docker-compose.yml` sobe três serviços:

| Serviço | O que faz |
|---|---|
| `db` | Banco PostgreSQL 17. Não expõe porta: só os outros containers o enxergam. |
| `app` | O sistema (API + telas). Responde em `http://IP-DO-SERVIDOR:8080`. Aplica as migrations e cria o primeiro administrador sozinho. |
| `backup` | Dump diário do banco em `./dados/backups` (guarda 14 dias, 8 semanas e 12 meses). |

Opcional: `caddy` (perfil `https`) para acessar por HTTPS com certificado interno.

---

## 1. Instalação

Pré-requisitos: Linux com Docker e o plugin `docker compose` (v2).

```bash
sudo mkdir -p /opt/cbh-abastecimento
```

Copie todos os arquivos deste projeto para `/opt/cbh-abastecimento` e entre na pasta:

```bash
cd /opt/cbh-abastecimento
```

```bash
cp .env.example .env
```

Edite o `.env` e **troque pelo menos**:

- `DB_PASSWORD` — senha do banco (use só letras, números, `-` e `_`).
- `ADMIN_SENHA_INICIAL` — senha do primeiro administrador (mínimo 6 caracteres; será trocada no 1º acesso).
- `BIND_IP` — de preferência o IP da LAN do servidor (ex.: `192.168.0.20`).

Crie as pastas de dados e ajuste o dono (sem isso as fotos dão `EACCES` e os backups ficam vazios):

```bash
mkdir -p dados/fotos dados/backups
```

```bash
sudo chown -R 1000:1000 dados/fotos
```

```bash
sudo chown -R 999:999 dados/backups
```

Suba tudo:

```bash
docker compose up -d --build
```

```bash
docker compose ps
```

`app` e `db` devem aparecer como **healthy** (o app leva até ~40 s na primeira vez). Abra `http://IP-DO-SERVIDOR:8080`, entre com `ADMIN_LOGIN` / `ADMIN_SENHA_INICIAL` e defina a nova senha.

## 2. Portainer e firewall

- O `build` precisa dos arquivos no servidor: faça o primeiro `docker compose up -d --build` pelo terminal. Depois a stack `cbh-abastecimento` aparece no Portainer e pode ser reiniciada por lá.
- Libere a porta **só para a rede interna**, por exemplo:

```bash
sudo ufw allow from 192.168.0.0/24 to any port 8080 proto tcp
```

- **Nunca** faça redirecionamento de porta no roteador. Se o Wi-Fi da garagem estiver em outra VLAN, libere apenas a porta do app para ela.

## 3. Primeiros passos

1. **Configurações** (menu lateral do admin) — tudo que muda a cara e o comportamento do sistema fica aqui:
   - *Aparência e layout*: nome do app, empresa, tema claro/escuro, cores (destaque, abastecido, não abastecido), tamanho da letra, densidade, cantos, quadro da frota (colunas, tamanho, rótulo, ponto do diário), blocos e ordem do Painel do admin, animações, vibração. As mudanças aparecem na hora como prévia e valem para todos ao salvar.
   - *Movimento*: como o movimento funciona (sem horário) e as permissões **abastecedor reabre o último movimento** e **corrige os próprios lançamentos com o movimento aberto** (ligadas por padrão).
   - *Lançamento*: foto obrigatória, odômetro, confirmação, fila sem internet, atualização do quadro, atalhos de ARLA, motivos de "roleta não lida" e **campos extras**.
   - **Campos extras**: em *Configurações → Lançamento → Campos extras do lançamento*, digite o nome (ex.: "Nível do óleo") e clique em **Incluir campo**. Escolha o tipo de resposta (número inteiro, número com vírgula, texto curto, Sim/Não ou lista de opções), a unidade, os limites, a dica, para quais tipos de veículo pedir e se é obrigatório. Ao **Salvar**, o campo aparece no celular do abastecedor em poucos segundos (ao abrir a tela de lançamento ele já busca a configuração), depois do diesel. Os valores aparecem no detalhe do lançamento, podem ser corrigidos e saem como colunas no relatório R2. Para parar de pedir, desligue **Ativo** (os valores antigos continuam no relatório); remover o campo esconde o nome dele.
   - *Limites e alertas*, *Motivos de não abastecimento* (incluir, renomear, ordenar, desativar), *Tipos de veículo* (padrões no cadastro), *Relatórios* (colunas do R2 no layout da planilha), *Fotos* (retenção e compressão), *Este aparelho* (tema e letra só neste celular) e *Sistema e auditoria*.
   - Cada seção tem **Restaurar padrão**. Os valores do `.env` servem só como ponto de partida.
2. **Cadastros → Veículos → Importar planilha**. Clique em **Planilha modelo** para baixar o Excel (colunas certas, listas de opções e uma aba de instruções), preencha uma linha por veículo e envie o arquivo: **os veículos são cadastrados na hora**. Nº de ordem que já existe é atualizado; linhas com erro ficam de fora e aparecem na tela com o motivo, para corrigir e reenviar. O botão **Exportar** (ou **Frota atual**) baixa a frota no mesmo formato, para editar em massa e reenviar. Também aceita CSV com `;` (modelo em `modelos/veiculos-modelo.csv`).

   | Coluna | Obrigatória | Exemplo | Observação |
   |---|---|---|---|
   | `numero_ordem` | sim | `30101` | único |
   | `placa` | não | `ABC1D23` | |
   | `tipo` | sim | `ONIBUS` | `ONIBUS`, `APOIO` ou `MAQUINA` |
   | `modelo` | não | `Marcopolo Torino · MB OF-1721` | carroceria · chassi |
   | `tanque_diesel_l` | sim | `300` | litros |
   | `tanque_arla_l` | não | `40` | litros |
   | `usa_roleta` | não | `S` | padrão pelo tipo |
   | `usa_arla` | não | `S` | padrão pelo tipo |
   | `abastecimento_diario_obrigatorio` | não | `N` | padrão: `S` para tanque ≥ 600 L |
   | `controla_pendencia` | não | `S` | entra na lista diária / quadro |
   | `ativo` | não | `S` | |

   Na planilha os títulos são amigáveis (Nº de ordem, Tipo, Tanque diesel (L), Tem roleta…); os nomes técnicos acima também são aceitos. Tipo aceita `Ônibus`, `Apoio`, `Máquina`. Booleanos aceitam `S/N`, `SIM/NAO`, `1/0`, `true/false`.
3. **Cadastros → Usuários**: crie os abastecedores (e, se quiser, **conferentes**). O sistema mostra uma senha provisória; no primeiro acesso a pessoa troca. Perfis:
   - **Administrador**: tudo.
   - **Abastecedor**: Painel, Movimentos e Resumo.
   - **Conferente**: só consulta — **Movimentos** (lista com filtros, detalhe de cada noite com lançamentos, fotos e histórico) e **Relatórios** (com exportação XLSX/CSV). Não abre, fecha, lança, corrige nem exclui nada; a API recusa qualquer alteração.
4. **Para o abastecedor** o app tem três abas: **Painel** (todo o trabalho: iniciar o movimento, quadro → lançar, não abasteceu, seleção de vários, fechar; o botão *Máquina / fora da lista* lança o que não está no quadro), **Movimentos** (a relação dos movimentos fechados: toque num deles para ver o quadro e, se puder, reabrir) e **Resumo** (só informativo: progresso da equipe, minha noite, prioridades entre os que faltam, lançamentos por hora, equipe, últimas noites e meus lançamentos com correção dentro da janela).
5. **Para o admin e o conferente**, *Movimentos* é uma lista com filtros (período, situação aberto/fechado e operador que iniciou ou fechou), totais de abastecidos, não abastecidos, diesel e ARLA, e exportação. Toque numa linha para ver o detalhe (com botões para baixar os lançamentos e os não abastecidos daquele dia). O lançamento manual do admin fica dentro do detalhe do movimento aberto.
6. **Filtros com data e hora**: em *Movimentos* e no período *Personalizado* dos Relatórios, os campos De/Até têm data **e hora**. Com hora, entram os movimentos **iniciados** dentro do intervalo — ex.: de 07/12 17:00 até 08/12 05:00 traz exatamente o movimento da noite de 07/12, mesmo passando da meia-noite. Os atalhos (7, 30 dias…) pegam os dias inteiros.
6. **Relatórios em PDF**: o botão *Imprimir / PDF* gera uma folha própria de relatório — cabeçalho com a empresa, código e nome do relatório, período, filtros usados e quem emitiu; quadro de destaques com os totais; tabela com o cabeçalho repetido em cada página, linha de total e situações críticas em vermelho; rodapé com *Página X de Y*. Relatórios com muitas colunas saem em A4 deitado. Na janela de impressão escolha *Salvar como PDF* (no Chrome/Edge, deixe *Cabeçalhos e rodapés* desmarcado).
8. **No celular**: abra `http://IP-DO-SERVIDOR:8080` no Chrome → menu ⋮ → **Adicionar à tela inicial**. A câmera funciona em HTTP.

## 4. Treino com dados de demonstração

```bash
docker compose exec app npm run seed:demo
```

Cria ~100 ônibus, 1 apoio, 2 máquinas, os abastecedores `marcos`, `joana` e `pedro` e a conferente `carla` (senha `123456`) e 14 noites de histórico.

**Antes de entrar em produção, zere tudo** (apaga banco, fotos e backups):

```bash
docker compose down -v
```

```bash
sudo rm -rf dados/fotos/* dados/backups/*
```

```bash
docker compose up -d
```

## 5. Regras de operação (resumo)

- **Movimento** = a noite de abastecimento, **sem horário fixo**. O operador que chega abre o movimento do dia (os veículos entram cinza). Ele pertence ao **dia em que foi aberto**: aberto dia 07 às 17:00 e fechado dia 08 às 05:00 é o movimento de 07. Continua aberto depois da meia-noite e na troca de operador (12x36) — quem chega continua no mesmo; não dá para abrir outro enquanto ele estiver aberto. Aberto há mais de 24 h, o painel do admin avisa. **Um movimento por dia**: fechado o de hoje, o Painel avisa que ele já foi feito e aponta para a aba Movimentos; no dia seguinte volta o botão *Iniciar movimento*.
- **Desfecho por veículo**: todo veículo da lista termina **ABASTECIDO** ou **NÃO ABASTECIDO** (com motivo e "ciente"). Máquinas não entram na lista, mas podem ser lançadas.
- **Roleta obrigatória** para quem tem roleta, inclusive ao marcar "não abasteceu". Se não der para ler, marque "não consegui ler" e escolha o motivo. Saltos grandes pedem confirmação.
- **Seleção múltipla**: no quadro, **segure** um número cinza → toque em outros → "Não abasteceram (N)" → motivo, roleta de cada um e ciência. Um toque rápido abre o resumo do veículo.
- **Fechamento**: feito pelo operador, só com **todos** os veículos da lista abastecidos ou marcados como não abastecidos com a roleta anotada; o sistema mostra a lista do que falta. Nada fecha por horário.
- **Cancelar (iniciou por engano)**: enquanto **nenhum veículo** foi preenchido (nada lançado, marcado como não abastecido ou com roleta anotada), quem iniciou vê no Painel o botão **Cancelar movimento**: o movimento some e o Painel volta para *Iniciar movimento* (fica na auditoria). Depois do primeiro veículo preenchido não dá mais para cancelar — o movimento tem que ser concluído e fechado. Movimento que já foi fechado e reaberto também não se cancela.
- **Movimentos fechados e reabrir**: ao fechar, o movimento sai do Painel e vai para a aba **Movimentos** (todos os abastecedores consultam). Só o operador que **iniciou ou fechou** aquele movimento pode reabri-lo — e só o **último**, enquanto nenhum outro estiver aberto; informa o motivo, que vai para a auditoria, volta ao Painel, corrige e fecha de novo. Os outros operadores só consultam; o admin reabre qualquer um (com justificativa).
- **Excluir movimento (admin)**: em *Movimento*, botão **Excluir** — pede justificativa e que se digite a data para confirmar. Apaga o movimento inteiro (lançamentos com as fotos, marcações de não abastecido e leituras de roleta); a leitura seguinte de cada veículo é recalculada a partir da anterior. Fica na auditoria com os totais. Excluir o movimento de hoje libera iniciar de novo. A permissão liga/desliga em *Configurações → Movimento*.
- **Corrigir com o movimento aberto**: enquanto o movimento estiver aberto (ou reaberto), o abastecedor edita os **próprios** lançamentos (diesel, ARLA, roleta, odômetro) e desfaz as próprias marcações de não abastecido, sem o limite de minutos — pelo quadro (toque no veículo → Ver lançamento → Corrigir) ou em Resumo → Meus lançamentos. Na correção dá para **trocar a foto do odômetro** (botão *Trocar foto*): a nova substitui a anterior, e a troca fica registrada no histórico. Cada correção fica no histórico. Liga/desliga em *Configurações → Movimento*.
- **Janela de correção**: o abastecedor corrige o próprio lançamento por 10 min (configurável) — ou enquanto o movimento estiver aberto, se a opção acima estiver ligada; depois, só o admin, com justificativa registrada no histórico.
- **Dois abastecedores no mesmo veículo**: o segundo recebe "Veículo 30123 já lançado por Marcos às 21:14" e nada é duplicado.
- **Wi-Fi caindo**: o lançamento fica numa fila no próprio celular (cabeçalho mostra "N aguardando envio") e é reenviado sozinho quando a rede volta. Reenviar não duplica.

### Segurança de acesso

- **Sessão** em cookie `HttpOnly` + `SameSite=Strict` (e `Secure` no perfil HTTPS), com validade de `SESSAO_HORAS` (14 h). O token fica só com hash no banco.
- **Sair** apaga a sessão no servidor e recarrega a página direto no login: nada do usuário anterior fica na memória do navegador. As **outras abas** abertas saem junto. O botão **voltar** do navegador não mostra telas de quem saiu (a página não é guardada em cache e é conferida de novo no servidor).
- O app confere a sessão ao voltar para a tela e de minuto em minuto: usuário **inativado** ou com **senha resetada** pelo admin cai para o login na hora.
- **Trocar a senha** encerra as sessões nos outros aparelhos; entrar de novo no mesmo aparelho descarta a sessão anterior dele.
- Login: 5 tentativas erradas bloqueiam por 15 min (por login + IP); o tempo de resposta é o mesmo para login que não existe.
- Pedidos que alteram dados vindos de outro site são recusados (checagem de origem, além do SameSite). Cabeçalhos: CSP, `X-Frame-Options: DENY`, `nosniff`, `Permissions-Policy` (só câmera), `Cross-Origin-Opener-Policy`; respostas da API com `Cache-Control: no-store`.
- **Lançamentos guardados sem rede** ficam marcados com quem lançou: se outra pessoa entrar no mesmo celular, ela não vê nem envia os lançamentos do colega. Ao sair com envios pendentes, o app avisa antes.

## 6. Backup e restauração

Tudo o que importa está em `./dados`:

- `dados/backups/` — dumps diários do banco (`.sql.gz`).
- `dados/fotos/` — fotos das bombas.

Aponte o **Duplicati** (ou outra ferramenta) para `./dados`. **Não** copie a pasta crua do Postgres.

Backup manual agora:

```bash
docker compose exec backup /backup.sh
```

Restaurar um dump num banco vazio (troque o arquivo e, se mudou, usuário/banco):

```bash
docker compose down -v && docker compose up -d db
```

```bash
gunzip -c dados/backups/daily/abastecimento-AAAAMMDD.sql.gz | docker compose exec -T db psql -U abastecimento -d abastecimento
```

```bash
docker compose up -d
```

## 7. Atualizar a versão

Substitua os arquivos do projeto **mantendo `.env` e `dados/`** e rode:

```bash
docker compose up -d --build
```

As migrations do banco rodam sozinhas na subida.

## 8. HTTPS opcional

Necessário apenas para instalar como app de verdade e abrir sem rede. No `.env`, ajuste `HTTPS_IP` (IP da LAN do servidor), `HTTPS_HOST`, `COOKIE_SECURE=true` e `TRUST_PROXY=true`. Depois:

```bash
docker compose --profile https up -d
```

Acesse `https://IP-DO-SERVIDOR:8443` (ou a porta de `HTTPS_PORT`), sempre com `https://` na frente.

### Certificado confiável nos aparelhos

O Caddy cria uma autoridade certificadora própria. Até ela ser instalada, o navegador mostra o certificado como **não válido** (dá para continuar, mas o app não instala e o aviso aparece sempre). Instale **o certificado raiz** uma vez em cada aparelho:

```bash
docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt ./caddy-raiz.crt
```

Passe o `caddy-raiz.crt` para o aparelho (e-mail, WhatsApp, cabo, pasta compartilhada) e:

- **Android:** Configurações → Segurança (ou Segurança e privacidade) → Mais configurações → Criptografia e credenciais → Instalar certificado → **Certificado CA**. O nome do menu muda um pouco entre marcas; procure por “certificado CA” na busca das Configurações.
- **iPhone/iPad:** abra o arquivo e toque em Permitir; em Ajustes → Geral → VPN e Gerenciamento de Dispositivo, instale o perfil. Depois, em Ajustes → Geral → Sobre → **Ajustes de Confiança de Certificados**, ative a confiança total para “Caddy Local Authority”. Sem este último passo o Safari continua mostrando como não válido.
- **Windows:** dê dois cliques no arquivo → Instalar certificado → Máquina local → “Colocar todos os certificados no repositório a seguir” → **Autoridades de Certificação Raiz Confiáveis**. Feche e abra o navegador.
- **Linux (Chrome):** Configurações → Privacidade e segurança → Segurança → Gerenciar certificados → Autoridades → Importar, marcando “Confiar neste certificado para identificar sites”.

Depois de instalar, feche a aba e abra o endereço de novo.

O certificado do site vale poucas horas e o Caddy renova sozinho; o raiz vale 10 anos e **não muda** enquanto o volume `caddy_data` existir. Se o volume for apagado (`docker compose down -v`), o Caddy cria outra autoridade e será preciso instalar o novo raiz em todos os aparelhos.

## 9. Problemas comuns

| Sintoma | Causa / solução |
|---|---|
| `app` reiniciando sem parar | `ADMIN_SENHA_INICIAL` vazia ou com menos de 6 caracteres (veja `docker compose logs app`). |
| Erro `EACCES` ao salvar foto | Falta `sudo chown -R 1000:1000 dados/fotos`. |
| Pasta de backups vazia | Falta `sudo chown -R 999:999 dados/backups`. |
| Celular não abre o sistema | Rede/firewall. No servidor: `curl http://IP:8080/api/health`. Confira o `ufw` e se o celular está no mesmo Wi-Fi/VLAN. |
| "Muitas tentativas" no login | 5 senhas erradas em 15 min bloqueiam aquele usuário naquele aparelho por 15 min. Espere ou peça ao admin para resetar a senha. |
| HTTPS: `ERR_CONNECTION_REFUSED` | O Caddy não está rodando: suba com `docker compose --profile https up -d` e confira em `docker compose ps`. |
| HTTPS: `ERR_SSL_PROTOCOL_ERROR` ao abrir pelo IP | `Caddyfile` sem `default_sni` (versões antigas). Atualize o `Caddyfile` e rode `docker compose --profile https restart caddy`. |
| HTTPS: certificado “não válido” | Falta instalar o certificado raiz no aparelho (seção 8). |
| Login não funciona por `http://` | Com `COOKIE_SECURE=true` o login só funciona pelo endereço `https://`. |
| Hora errada nos lançamentos | Ajuste `TZ` no `.env` e o relógio do servidor (`timedatectl`). |

---

## Desenvolvimento

Monorepo npm workspaces: `packages/shared` (regras e schemas), `apps/api` (Fastify + Prisma), `apps/web` (React + Vite + Tailwind).

```bash
npm install
```

Com um PostgreSQL local em `DATABASE_URL`:

```bash
npm run prisma:migrate -w @cbh/api
```

```bash
npm run dev:api
```

```bash
npm run dev:web
```

Testes: `npm test` (unitários + API; usa o banco `abastecimento_test`) e `npm run test:e2e` (Playwright, com o app rodando em `E2E_URL`, padrão `http://localhost:3000`).
