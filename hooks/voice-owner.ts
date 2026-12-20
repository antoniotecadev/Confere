/**
 * Há um só reconhecedor de voz no dispositivo, mas vários ecrãs ouvem os seus eventos
 * (ex.: o carrinho fica montado por baixo do ecrã de produto, e o modo inteligente por cima do carrinho).
 * Só o "dono" actual trata os eventos; quem começa a ouvir passa a ser o dono.
 */
export const recognizerOwner: { current: symbol | null } = { current: null };
