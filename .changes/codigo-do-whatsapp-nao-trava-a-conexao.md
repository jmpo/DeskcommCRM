---
impacto: nada_mudou
secao: corrigido
titulo: Conectar o WhatsApp por código volta a completar, e uma tentativa que falhou já não trava a conexão
---
O WAHA 2026.11.1 mandava ao celular um dos campos do código num formato que o WhatsApp recusa, e a vinculação por código podia não terminar nunca (o QR não passa por aí). O serviço passa a ligar com o conserto que a biblioteca já aceitou, sem imagem nova e sem mexer em número já conectado. Além disso, quando alguém pedia o código para conectar o WhatsApp e ele vencia antes de ser digitado, a conexão ficava pela metade: dali em diante "Tentar de novo" falhava sempre, e só o administrador conseguia destravar. Agora a tentativa morta é descartada sozinha e a próxima começa limpa; um número que já foi conectado nunca perde a vinculação por isso. E quem sai da página para digitar o código no WhatsApp encontra, ao voltar, o mesmo código na tela, em vez de pedir outro que anulava o primeiro. A tela também passou a dizer que não é preciso escanear nada: a opção de digitar o código fica embaixo. Crédito: @jmpo.
