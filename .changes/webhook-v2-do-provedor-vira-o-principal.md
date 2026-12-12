---
impacto: nada_mudou
secao: alterado
titulo: O webhook da API v2 do provedor associado pode virar o principal, com volta atrás
---
Depois da comparação em que o webhook novo (API v2) do provedor associado entrega ao lado do antigo sem entrar na conversa, a instalação ganha a TROCA: o webhook novo passa a ser o que entra na conversa, e o antigo fica desligado no provedor, sem ser apagado. Pedir a troca para a versão anterior religa o antigo e desliga o novo — a mesma operação nos dois sentidos, que pode ser repetida sem desfazer o que já fez. Conectar, reconectar e excluir um número passam a respeitar a versão do webhook em vigor: reconectar não religa o webhook guardado da outra versão, e excluir apaga os dois. Nada muda enquanto ninguém fizer a troca. Crédito: @jmpo.
