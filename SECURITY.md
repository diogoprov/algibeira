# Segurança

## Como avisar uma falha

Use o [aviso privado do GitHub](https://github.com/diogoprov/algibeira/security/advisories/new). Só quem mantém o projeto vê o que você escrever.
É preciso ter conta no GitHub. Não abra uma issue: ela é pública.

Conte, se puder:

- o que acontece e o que alguém conseguiria fazer com a falha;
- os passos para repetir;
- a versão do FinApp e o sistema (Mac ou Windows).

**Não envie dados reais:** nada de banco `finapp.db`, faturas, extratos, senhas ou números de conta. Use valores inventados.

## O que esperar

O FinApp é mantido por uma pessoa, sem prazo garantido de resposta. Os avisos são lidos, e a correção sai numa versão nova, que diz o que
foi corrigido. Se quiser, seu nome aparece no agradecimento. Não há recompensa em dinheiro.

Pedimos que espere a correção sair antes de publicar os detalhes.

## Versões com correção

Só a [versão mais recente](https://github.com/diogoprov/algibeira/releases/latest) recebe correções: o suporte de cada versão acaba quando sai a próxima.

## O que conta como falha

- Outra página, outro programa ou outro computador da rede ler ou mudar os dados do FinApp.
- Um arquivo importado executar código ou gravar fora do lugar.
- O app enviar pela internet algo que o [README](README.md#seus-dados) não diz.

Já é conhecido e está no README: o banco não é criptografado, e os instaladores não têm assinatura paga da Apple nem do Windows.

Erro de conta, de leitura de arquivo ou de tela não é falha de segurança: [abra uma issue](https://github.com/diogoprov/algibeira/issues), sem dados reais.
