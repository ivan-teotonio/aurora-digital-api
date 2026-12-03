import { z } from 'zod';

import { paginationSchema } from '../../shared/http/pagination';

const productName = z.string().trim().min(2).max(120);
const productDescription = z.string().trim().max(1000);
const productPriceInCents = z.number().int().positive();

export const createProductSchema = z.object({
  name: productName,
  description: productDescription.optional(),
  priceInCents: productPriceInCents,
});

export const updateProductSchema = z
  .object({
    name: productName.optional(),
    description: productDescription.nullable().optional(),
    priceInCents: productPriceInCents.optional(),
    active: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Informe pelo menos um campo para atualizar',
  });

export const productParamsSchema = z.object({
  id: z.uuid('Identificador inválido'),
});

export const listProductsQuerySchema = paginationSchema.extend({
  active: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  search: z.string().trim().min(1).max(120).optional(),
});

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type ProductParams = z.infer<typeof productParamsSchema>;
export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;
