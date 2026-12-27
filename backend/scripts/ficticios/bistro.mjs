// Bistrô Laranjeira: hamburgueria e pizzaria com salão, balcão e entrega. Vende mais à noite e no fim de semana.
// nome: [unidade, saldo de hoje, mínimo]
const ingredientes = {
  "Pão brioche": ["un", 86, 30], "Blend bovino 160 g": ["un", 64, 25], "Hambúrguer de grão-de-bico": ["un", 22, 10],
  "Frango empanado": ["un", 31, 12], "Queijo cheddar": ["kg", 4.2, 1], "Queijo muçarela": ["kg", 6.5, 2],
  "Queijo gorgonzola": ["kg", 1.4, 0.5], Bacon: ["kg", 0.8, 1], Alface: ["kg", 1.6, 0.5], "Repolho roxo": ["kg", 2.1, 0.5], "Cebola roxa": ["kg", 3, 1],
  Tomate: ["kg", 5, 1.5], Batata: ["kg", 18, 5], "Massa de pizza": ["un", 27, 10], "Molho de tomate": ["l", 6, 2],
  Calabresa: ["kg", 3.5, 1], "Lata de refrigerante": ["un", 96, 24], Chope: ["l", 42, 15], "Água mineral": ["un", 60, 24],
  Limão: ["kg", 4, 1], Morango: ["kg", 0, 1],
};

// Pizza em três tamanhos: preço, massa, recheio e adicional mudam juntos. A massa conta em bolas de 300 g.
const massa = { por: [0.7, 1, 1.5] };
const molho = { por: [0.08, 0.12, 0.18] };
const pizza = (broto) => ({
  tamanhos: [["Broto", broto], ["Média", broto + 1700], ["Grande", broto + 2900]],
  addons: [["Bacon", [500, 700, 900], "Bacon", [0.1, 0.2, 0.3]], ["Borda recheada", [800, 1000, 1200], "Queijo muçarela", [0.1, 0.15, 0.2]], ["Orégano", 0]],
});

// categoria: [nome, descrição, preço, receita {ingrediente: quantidade ou [quantidade, pode tirar]}, extras]
const cardapio = {
  Hambúrgueres: [
    ["Laranjeira Burger", "Blend 160 g, cheddar, cebola roxa caramelizada e maionese da casa no brioche.", 3890,
      { "Pão brioche": 1, "Blend bovino 160 g": 1, "Queijo cheddar": 0.04, "Cebola roxa": [0.03, true] },
      { addons: [["Bacon extra", 600], ["Ovo", 300], ["Cheddar extra", 500]] }],
    ["Smash Duplo", "Dois discos prensados na chapa, cheddar duplo e picles.", 3490,
      { "Pão brioche": 1, "Blend bovino 160 g": 1, "Queijo cheddar": 0.06 }, { promo: 2990, addons: [["Bacon extra", 600]] }],
    ["Bacon Lovers", "Blend 160 g, muito bacon crocante, cheddar e barbecue.", 4290,
      { "Pão brioche": 1, "Blend bovino 160 g": 1, "Bacon": 0.05, "Queijo cheddar": 0.04 }],
    ["Crispy Chicken", "Frango empanado crocante, repolho roxo e picles no pão com gergelim.", 3690,
      { "Pão brioche": 1, "Frango empanado": 1, "Repolho roxo": [0.04, true] }],
    ["Veggie da Horta", "Hambúrguer de grão-de-bico, aspargos grelhados, tomate e alface.", 3590,
      { "Pão brioche": 1, "Hambúrguer de grão-de-bico": 1, Alface: [0.03, true], Tomate: [0.04, true] }],
  ],
  Pizzas: [
    ["Margherita", "Molho de tomate, muçarela, tomate e manjericão fresco.", 0,
      { "Massa de pizza": massa, "Molho de tomate": molho, "Queijo muçarela": { por: [0.15, 0.25, 0.38] }, Tomate: { por: [0.06, 0.1, 0.15], tirar: true } }, pizza(3990)],
    ["Calabresa", "Calabresa fatiada, cebola roxa e azeitonas.", 0,
      { "Massa de pizza": massa, "Molho de tomate": molho, "Queijo muçarela": { por: [0.1, 0.15, 0.23] }, Calabresa: { por: [0.1, 0.15, 0.23] }, "Cebola roxa": { por: [0.03, 0.05, 0.08], tirar: true } }, pizza(4190)],
    ["Quatro Queijos", "Muçarela, gorgonzola, parmesão e catupiry.", 0,
      { "Massa de pizza": massa, "Molho de tomate": molho, "Queijo muçarela": { por: [0.12, 0.2, 0.3] }, "Queijo gorgonzola": { por: [0.05, 0.08, 0.12] } }, pizza(4790)],
  ],
  Porções: [
    ["Fritas rústicas", "Batata com casca, alecrim e páprica. Serve duas pessoas.", 2690, { Batata: 0.4 },
      { addons: [["Cheddar e bacon", 900], ["Maionese da casa", 300]] }],
    ["Onion rings", "Anéis de cebola empanados com molho barbecue.", 2490, { "Cebola roxa": 0.25 }],
    ["Bolinho de costela", "Seis unidades, com geleia de pimenta.", 3290, {}],
  ],
  Bebidas: [
    ["Chope Pilsen 400 ml", "Gelado, tirado na hora.", 1490, { Chope: 0.4 }],
    ["Limonada suíça", "Limão batido com leite condensado.", 1290, { Limão: 0.15 }],
    ["Refrigerante", "Cola, guaraná ou laranja. 350 ml.", 790, { "Lata de refrigerante": 1 }],
    ["Água mineral", "Com ou sem gás. 500 ml.", 590, { "Água mineral": 1 }],
  ],
  Sobremesas: [
    ["Bolo de chocolate", "Em camadas, com calda quente e chantilly.", 2290, {}],
    ["Petit gâteau", "Bolinho quente de recheio cremoso, com sorvete de baunilha.", 2490, {}],
    // O morango está zerado: mostra como fica um produto esgotado.
    ["Torta de morango", "Pão de ló, morangos frescos e chantilly.", 1990, { Morango: 0.15 }],
  ],
};

// [taxa em centavos, bairros], perto é mais barato.
const entrega = [
  [500, ["Pinheiros", "Vila Madalena"]],
  [800, ["Jardim Paulista", "Sumaré", "Alto de Pinheiros"]],
  [1200, ["Perdizes", "Itaim Bibi", "Butantã"]],
];

const clientes = ["João", "Fernanda", "Lucas", "Camila", "Pedro", "Beatriz", "Rafael", "Juliana", "Marcos", "Aline"];
// Pedidos típicos; os mais comuns aparecem mais vezes.
const combos = [
  [["Laranjeira Burger", 1], ["Fritas rústicas", 1], ["Refrigerante", 1]],
  [["Smash Duplo", 2], ["Refrigerante", 2]],
  [["Smash Duplo", 1], ["Limonada suíça", 1]],
  [["Laranjeira Burger", 2], ["Chope Pilsen 400 ml", 2]],
  [["Margherita", 1], ["Refrigerante", 2]],
  [["Bacon Lovers", 1], ["Fritas rústicas", 1], ["Chope Pilsen 400 ml", 1]],
  [["Smash Duplo", 1], ["Fritas rústicas", 1]],
  [["Calabresa", 1], ["Chope Pilsen 400 ml", 3]],
  [["Crispy Chicken", 1], ["Limonada suíça", 1], ["Bolo de chocolate", 1]],
  [["Laranjeira Burger", 1], ["Petit gâteau", 1]],
  [["Quatro Queijos", 1], ["Água mineral", 2]],
  [["Veggie da Horta", 1], ["Limonada suíça", 1]],
  [["Bolinho de costela", 1], ["Chope Pilsen 400 ml", 4]],
];

/** O que está acontecendo agora: contas fechadas, mesas abertas, pedidos na cozinha e na rua. */
async function agora({ api, ing, prod, item, doCombo, vender, avancar, mesa, fechar, online, para, sair }) {
  await fechar(3, [[item("Margherita"), item("Chope Pilsen 400 ml", 2)], [item("Bolo de chocolate")]], ["pix"]);
  await fechar(5, [[item("Laranjeira Burger", 2), item("Fritas rústicas"), item("Refrigerante", 2)]], ["credito", "pix"]);
  await fechar(8, [[item("Calabresa"), item("Limonada suíça", 3)]], ["debito", "debito", "pix"]);
  for (const c of [combos[0], combos[1], combos[5]]) await avancar((await vender(doCombo(c), { customerName: "Aline" })).id, "entregue");

  const semCebola = { removedIngredientIds: [ing["Cebola roxa"]] };
  const comCheddar = { addonIds: [prod["Fritas rústicas"].addons[0].id] };
  const m2 = await mesa(2, [[item("Chope Pilsen 400 ml", 2), item("Onion rings")], [item("Laranjeira Burger", 2, semCebola), item("Fritas rústicas", 1, comCheddar)]]);
  await avancar(m2.orders[0].id, "entregue");
  await avancar(m2.orders[1].id, "preparo");
  const m4 = await mesa(4, [[item("Margherita"), item("Refrigerante", 2)], [item("Petit gâteau", 2)]]);
  await avancar(m4.orders[0].id, "entregue");
  const m7 = await mesa(7, [[item("Bacon Lovers"), item("Smash Duplo"), item("Limonada suíça", 2)]]);
  await avancar(m7.orders[0].id, "pronto");
  await mesa(10, [[item("Bolinho de costela"), item("Chope Pilsen 400 ml", 4)]]);
  await avancar((await vender([item("Smash Duplo", 2), item("Refrigerante", 2)], { customerName: "João" })).id, "preparo");
  await online("Fernanda", "pix", [item("Laranjeira Burger"), item("Fritas rústicas"), item("Limonada suíça")], { notes: "Retiro às 20h" });
  await online("Camila", "credito", [item("Quatro Queijos"), item("Refrigerante", 2)], para("Vila Madalena", "Rua Harmonia", "210", { complement: "casa 2" }));
  const pronto = await online("Rafael", "dinheiro", [item("Smash Duplo", 2), item("Fritas rústicas")],
    { receivedCents: 15000, ...para("Pinheiros", "Rua dos Pinheiros", "1024", { complement: "apto 81", reference: "prédio de tijolinho" }) });
  await avancar(pronto.id, "pronto");
  const naRua = await online("Juliana", "pix", [item("Margherita"), item("Petit gâteau")], para("Sumaré", "Rua Oscar Freire", "2250", { cep: "05409-012" }));
  await sair(naRua.id);
  await api("GET", "/table-codes?from=1&to=12");
}

export default {
  empresa: {
    name: "Bistrô Laranjeira", serviceFeeBps: 1000, addressCep: "05422010", addressStreet: "Rua dos Pinheiros", addressNumber: "870",
    addressDistrict: "Pinheiros", addressCity: "São Paulo", addressState: "SP",
  },
  dono: "Marina Costa",
  garcom: "Rafa Lima",
  ingredientes,
  cardapio,
  entrega,
  clientes,
  // Vendas por dia da semana (domingo a sábado), entre 11h30 e 22h30.
  porDia: [9, 4, 5, 6, 7, 11, 13],
  horario: [690, 1350],
  combos: () => combos,
  agora,
};
