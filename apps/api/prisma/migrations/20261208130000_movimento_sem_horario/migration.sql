-- O movimento deixa de depender de horário (abre quem chega, fecha quando a frota estiver conferida):
-- remove as configurações de horário e de abertura/fechamento automáticos que estavam salvas.
DELETE FROM "configuracoes" WHERE "chave" IN ('movimento_hora_inicio', 'movimento_hora_fim', 'abertura_automatica', 'fechamento_automatico');
