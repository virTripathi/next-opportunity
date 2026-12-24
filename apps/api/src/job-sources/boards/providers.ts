export const providers = ['greenhouse', 'lever', 'ashby'] as const;
export type Provider = (typeof providers)[number];

export const isBoardSource = (sourceId: string) => providers.some((p) => p === sourceId);
