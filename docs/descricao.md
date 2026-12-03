# Processo seletivo · Desafio técnico

Desenvolvedor Back-end Júnior
Desenvolva uma API funcional com integração de pagamentos em ambiente de testes, demonstrando suas habilidades de organização, segurança e resolução de problemas.

## Escopo

Somente API back-end
Prazo de entrega
04/12/2026 às 23h59
Entrega
Repositório GitHub

### 1. Objetivo

Avaliar suas habilidades de desenvolvimento back-end, criação de APIs, persistência de dados, integração com serviços externos, organização do código e capacidade de solucionar problemas.

Você terá liberdade para definir a ideia, finalidade e regras de negócio da API. Não existe linguagem ou framework obrigatório. Não é necessário desenvolver uma interface gráfica ou aplicação front-end.

### 2. Proposta do desafio

Desenvolva uma API que permita criar e consultar transações de pagamento. A API poderá representar uma loja virtual, plataforma de serviços, sistema de pedidos, produtos digitais ou outra solução escolhida por você.

Defina os recursos, endpoints e regras de negócio de acordo com a sua proposta. Priorize a funcionalidade, a consistência dos dados e a clareza dos contratos da API.

### 3. Integração de pagamentos

É obrigatória a integração com uma das duas APIs de pagamento indicadas abaixo, em ambiente de testes (Sandbox/Staging). Escolha uma delas e consulte sua documentação:

#### Juntos Se Faz — Documentação e ambiente de testes.

#### Pagsmile — Site e documentação.

### 4. Requisitos mínimos

API HTTP funcional, com endpoints para criação e consulta de pagamentos.
Integração funcional com a API de testes do Juntos Se Faz ou da Pagsmile.
Persistência de transações em banco de dados.
Controle dos estados de pagamento e tratamento de erros de integração.
Validação dos dados recebidos e códigos de status HTTP adequados.
Organização do código em responsabilidades bem definidas.
Armazenamento seguro das credenciais e configuração por variáveis de ambiente.
Documentação obrigatória da API com Swagger/OpenAPI, incluindo todos os endpoints, parâmetros, schemas, exemplos de requisição e resposta e códigos de status HTTP.
Não é necessário criar telas. O Swagger UI é obrigatório e deve permitir consultar e testar os endpoints da API. cURL, Postman ou Insomnia podem ser utilizados como ferramentas complementares.

### 5. Liberdade tecnológica

A escolha de linguagem, frameworks, bibliotecas, banco de dados, arquitetura e regras de negócio ficará a critério do candidato. Não será concedida preferência a uma tecnologia.

### 6. Diferenciais

Os itens abaixo são opcionais e serão considerados positivamente:

Autenticação e autorização.
Histórico de transações e filtros.
Webhooks, quando disponíveis, com validação e idempotência.
Testes automatizados, inclusive cenários de erro.
Docker e Docker Compose.
Deploy em ambiente de testes.
Logs estruturados e boas práticas de segurança. 7. Critérios de avaliação
Critério Peso
Funcionalidade e contratos da API 25%
Integração de pagamentos 25%
Organização e qualidade do código 15%
Segurança e validação de dados 10%
Modelagem e persistência de dados 10%
Git e histórico de commits 5%
Documentação da API com Swagger/OpenAPI (obrigatório) 5%
README e facilidade de execução 5%
Total 100% 8. Utilização de inteligência artificial
O uso de inteligência artificial é permitido como suporte ao desenvolvimento e não será considerado um fator negativo. Documente no README.md:

Ferramentas utilizadas e etapas em que foram empregadas.
Funcionalidades ou trechos desenvolvidos com auxílio de IA e a finalidade desse uso.
Como o código foi revisado, validado e testado.
Caso não utilize IA, informe isso na documentação. O candidato deverá compreender o código entregue e estar preparado para explicar suas decisões técnicas em uma eventual entrevista.

### 9. Repositório, Git e commits

O histórico de desenvolvimento também será avaliado:

Realize commits ao longo do desenvolvimento, com alterações pequenas e coerentes.
Use mensagens claras e descritivas, preferencialmente no padrão Conventional Commits, como feat: add payment endpoint, fix: validate payment amount, test: cover payment failures e docs: update setup instructions.
Evite entregar todo o projeto em um único commit. Não existe quantidade mínima obrigatória.
Mantenha um arquivo .gitignore adequado e não publique senhas, tokens ou credenciais. 10. Entrega
Disponibilize um repositório GitHub acessível à equipe avaliadora, com o código-fonte e um README.md contendo:

Nome, descrição e objetivo do projeto.
Tecnologias utilizadas e arquitetura adotada.
Instruções para instalação, execução local e configuração do banco de dados.
Arquivo .env.example e instruções para as variáveis de ambiente, sem segredos.
Identificação da integração escolhida e explicação do fluxo de pagamentos.
Endereço de acesso ao Swagger UI e instruções para consultar e testar a API localmente.
Instruções para executar os testes, caso existam.
Explicação sobre o uso de inteligência artificial.
Link da API hospedada, caso exista.
Formato de envio
Responda ao e-mail recebido com as informações abaixo. Caso o repositório seja privado, solicite o usuário da equipe avaliadora para conceder acesso.

## Assunto: Entrega do desafio Back-end Júnior — Nome completo

Nome completo:
Link do repositório GitHub:
Integração de pagamento utilizada:
Swagger UI (URL ou rota local):
URL da API hospedada (opcional):
Observações (opcional):
Prazo de entrega
A entrega deve ser realizada até sexta-feira, 4 de dezembro de 2026, às 23h59 (horário de Brasília). Caso precise de uma extensão, solicite-a por e-mail antes do encerramento do prazo.

### 11. Considerações finais

    Não esperamos uma API de grande complexidade ou pronta para produção. Uma solução simples, funcional, segura e bem documentada será mais valorizada do que um projeto complexo e incompleto.

A ideia do projeto é inteiramente sua. Queremos conhecer sua maneira de pensar, desenvolver e solucionar problemas.

Boa sorte e bom desenvolvimento!
