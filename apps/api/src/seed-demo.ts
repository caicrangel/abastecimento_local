// Dados de demonstração para treino: ~100 ônibus, 1 apoio, 2 máquinas, 3 abastecedores, 14 movimentos de histórico.
// Uso: npm run seed:demo            (só roda com o banco sem movimentos)
//      npm run seed:demo -- --limpar (APAGA movimentos/lançamentos/veículos antes)
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { dataLocalISO, somarDias } from '@cbh/shared';
import { prisma } from './db';
import { env } from './env';
import { hashSenha } from './lib/senha';
import { dataDB } from './lib/util';

const limpar = process.argv.includes('--limpar');
let semente = 42;
const rnd = () => ((semente = (semente * 16807) % 2147483647) / 2147483647);
const entre = (a: number, b: number) => a + rnd() * (b - a);
const inteiro = (a: number, b: number) => Math.floor(entre(a, b + 1));

async function main() {
  const movs = await prisma.movimentos.count();
  if (movs && !limpar) {
    console.error('[seed:demo] O banco já tem movimentos. Use "npm run seed:demo -- --limpar" para apagar e recriar (CUIDADO).');
    process.exit(1);
  }
  if (limpar) {
    await prisma.abastecimentos.deleteMany();
    await prisma.movimento_veiculos.deleteMany();
    await prisma.movimentos.deleteMany();
    await prisma.veiculos.deleteMany();
    await prisma.auditoria.deleteMany();
  }

  // ---- usuários
  let admin = await prisma.usuarios.findFirst({ where: { perfil: 'ADMIN' } });
  if (!admin) {
    admin = await prisma.usuarios.create({ data: { nome: 'Administrador', login: 'admin', perfil: 'ADMIN', senha_hash: await hashSenha('admin123'), trocar_senha: false } });
    console.log('[seed:demo] admin / admin123');
  }
  const nomes = [
    ['Marcos Silva', 'marcos'],
    ['Joana Pereira', 'joana'],
    ['Pedro Santos', 'pedro'],
  ];
  const abastecedores = [];
  for (const [nome, login] of nomes) {
    abastecedores.push(
      await prisma.usuarios.upsert({
        where: { login },
        create: { nome, login, perfil: 'ABASTECEDOR', senha_hash: await hashSenha('123456'), trocar_senha: false },
        update: {},
      }),
    );
  }

  // conferente: só consulta movimentos e relatórios
  await prisma.usuarios.upsert({
    where: { login: 'carla' },
    create: { nome: 'Carla Conferente', login: 'carla', perfil: 'CONFERENTE', senha_hash: await hashSenha('123456'), trocar_senha: false },
    update: {},
  });

  // ---- veículos
  const criado = new Date(Date.now() - 40 * 86_400_000);
  const modelos300 = ['Marcopolo Torino · MB OF-1721', 'Caio Apache Vip · VW 17.230', 'Marcopolo Torino · VW 17.230 OD'];
  const modelos600 = ['Marcopolo Viale BRT · Volvo B340M', 'Caio Millennium BRT · MB O-500UA'];
  const veics = [];
  for (let i = 1; i <= 100; i++) {
    const grande = i % 12 === 0;
    veics.push({
      numero_ordem: String(30100 + i),
      placa: `HM${String.fromCharCode(65 + (i % 26))}${String(1000 + i).slice(-1)}${String.fromCharCode(65 + ((i * 7) % 26))}${String(10 + i).slice(-2)}`,
      tipo: 'ONIBUS' as const,
      modelo: grande ? modelos600[i % 2] : modelos300[i % 3],
      tanque_diesel_l: grande ? 600 : 300,
      tanque_arla_l: grande ? 60 : 40,
      usa_roleta: true,
      usa_arla: true,
      abastecimento_diario_obrigatorio: grande,
      controla_pendencia: true,
      criado_em: criado,
    });
  }
  veics.push({ numero_ordem: '80001', placa: 'GXP4C21', tipo: 'APOIO' as const, modelo: 'Caminhão socorro · VW 24.280', tanque_diesel_l: 275, tanque_arla_l: 35, usa_roleta: false, usa_arla: true, abastecimento_diario_obrigatorio: false, controla_pendencia: true, criado_em: criado });
  veics.push({ numero_ordem: '90010', placa: null, tipo: 'MAQUINA' as const, modelo: 'Gerador 180 kVA', tanque_diesel_l: 200, tanque_arla_l: null, usa_roleta: false, usa_arla: false, abastecimento_diario_obrigatorio: false, controla_pendencia: false, criado_em: criado });
  veics.push({ numero_ordem: '90011', placa: null, tipo: 'MAQUINA' as const, modelo: 'Empilhadeira 2,5 t', tanque_diesel_l: 60, tanque_arla_l: null, usa_roleta: false, usa_arla: false, abastecimento_diario_obrigatorio: false, controla_pendencia: false, criado_em: criado });
  for (const v of veics) await prisma.veiculos.upsert({ where: { numero_ordem: v.numero_ordem }, create: v, update: v });
  const todos = await prisma.veiculos.findMany();

  // ---- foto de exemplo (um JPEG pequeno)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320"><rect width="100%" height="100%" fill="#222"/><rect x="60" y="110" width="360" height="100" rx="10" fill="#111" stroke="#666" stroke-width="4"/><text x="240" y="182" font-size="64" text-anchor="middle" fill="#e8e8e8" font-family="monospace">0 1 8 4 5 2</text><text x="240" y="270" font-size="22" text-anchor="middle" fill="#aaa" font-family="sans-serif">FOTO DE DEMONSTRAÇÃO</text></svg>`;
  const foto = await sharp(Buffer.from(svg)).jpeg({ quality: 70 }).toBuffer();
  const thumb = await sharp(foto).resize(240).jpeg({ quality: 60 }).toBuffer();

  const motivos = await prisma.motivos_nao_abastecimento.findMany({ where: { sistema: false, ativo: true } });
  const hojeRef = dataLocalISO(new Date(), env.TZ);
  const roleta = new Map(todos.map((v) => [v.id, inteiro(10_000, 400_000)]));
  const pausado = todos.find((v) => v.numero_ordem === '30199')!; // fica sem abastecer (alerta de AT)

  for (let d = 14; d >= 1; d--) {
    const dataRef = somarDias(hojeRef, -d);
    const abertoEm = new Date(`${dataRef}T18:${String(inteiro(0, 20)).padStart(2, '0')}:00-03:00`);
    const abridor = abastecedores[d % 3];
    const mov = await prisma.movimentos.create({
      data: {
        data_referencia: dataDB(dataRef),
        status: 'FECHADO',
        aberto_em: abertoEm,
        aberto_por: abridor.id,
        fechado_em: new Date(abertoEm.getTime() + entre(8.2, 9.5) * 3600_000),
        fechado_por: abridor.id,
      },
    });
    const pasta = path.join(dataRef.slice(0, 4), dataRef.slice(5, 7), dataRef.slice(8, 10));
    await mkdir(path.join(env.FOTOS_DIR, pasta), { recursive: true });
    const lista = todos.filter((v) => v.controla_pendencia);
    let t = abertoEm.getTime() + 10 * 60_000;
    for (const v of lista) {
      const diario = v.abastecimento_diario_obrigatorio;
      const naoAbastece = v.id === pausado.id || (!diario && rnd() < 0.1) || (diario && rnd() < 0.01);
      const r0 = roleta.get(v.id)!;
      const rodou = naoAbastece && rnd() < 0.5 ? 0 : inteiro(250, 950);
      const rNova = r0 + rodou;
      roleta.set(v.id, rNova);
      const leitura = v.usa_roleta
        ? { roleta: BigInt(rNova), roleta_anterior: d === 14 ? null : BigInt(r0), passageiros: d === 14 ? null : rodou, movimentos_acumulados: d === 14 ? null : 1, roleta_lida_por: abridor.id, roleta_lida_em: new Date(t) }
        : {};
      t += entre(3, 6.5) * 60_000;
      const quem = abastecedores[inteiro(0, 2)];
      if (naoAbastece) {
        const mot = v.id === pausado.id ? motivos.find((m) => m.descricao === 'Manutenção')! : motivos[inteiro(0, motivos.length - 1)];
        await prisma.movimento_veiculos.create({
          data: {
            movimento_id: mov.id, veiculo_id: v.id, situacao: 'NAO_ABASTECIDO', na_lista: true, motivo_id: mot.id,
            ciencia_por: quem.id, ciencia_em: new Date(t), ciencia_texto: `Estou ciente de que o ${v.numero_ordem} não foi abastecido neste movimento`,
            ...leitura,
          },
        });
        continue;
      }
      await prisma.movimento_veiculos.create({ data: { movimento_id: mov.id, veiculo_id: v.id, situacao: 'ABASTECIDO', na_lista: true, ...leitura } });
      const tanque = Number(v.tanque_diesel_l);
      const diesel = Math.round(entre(tanque * 0.35, tanque * 0.88) * 10) / 10;
      const rel = path.join(pasta, `${v.numero_ordem}_${randomUUID()}.jpg`);
      await writeFile(path.join(env.FOTOS_DIR, rel), foto);
      await writeFile(path.join(env.FOTOS_DIR, rel.replace(/\.jpg$/, '.thumb.jpg')), thumb);
      await prisma.abastecimentos.create({
        data: {
          client_uuid: randomUUID(), movimento_id: mov.id, veiculo_id: v.id, usuario_id: quem.id,
          diesel_l: diesel, arla_l: v.usa_arla ? [0, 10, 10, 20, 20, 30][inteiro(0, 5)] : null,
          foto_path: rel, foto_bytes: foto.length, registrado_em: new Date(t),
        },
      });
    }
    // máquinas: abastecidas a cada 4 dias
    if (d % 4 === 0) {
      for (const v of todos.filter((x) => !x.controla_pendencia)) {
        t += 5 * 60_000;
        await prisma.movimento_veiculos.create({ data: { movimento_id: mov.id, veiculo_id: v.id, situacao: 'ABASTECIDO', na_lista: false } });
        const rel = path.join(pasta, `${v.numero_ordem}_${randomUUID()}.jpg`);
        await writeFile(path.join(env.FOTOS_DIR, rel), foto);
        await writeFile(path.join(env.FOTOS_DIR, rel.replace(/\.jpg$/, '.thumb.jpg')), thumb);
        await prisma.abastecimentos.create({
          data: { client_uuid: randomUUID(), movimento_id: mov.id, veiculo_id: v.id, usuario_id: abastecedores[0].id, diesel_l: Math.round(Number(v.tanque_diesel_l) * 0.5), foto_path: rel, foto_bytes: foto.length, registrado_em: new Date(t) },
        });
      }
    }
    process.stdout.write(`\r[seed:demo] movimento ${dataRef} criado`);
  }
  console.log('\n[seed:demo] pronto. Abastecedores: marcos, joana, pedro (senha 123456).');
}

await main();
await prisma.$disconnect();
