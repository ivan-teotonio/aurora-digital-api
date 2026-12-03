import type { Product } from '@prisma/client';

import { AppError } from '../../shared/errors/app-error';
import { pageMeta, type PageMeta } from '../../shared/http/pagination';
import { productRepository } from './product.repository';
import type {
  CreateProductInput,
  ListProductsQuery,
  UpdateProductInput,
} from './product.schemas';

export interface ProductListResponse {
  data: Product[];
  meta: PageMeta;
}

async function findByIdOrFail(id: string): Promise<Product> {
  const product = await productRepository.findById(id);

  if (!product) {
    throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produto não encontrado');
  }

  return product;
}

export const productService = {
  create(input: CreateProductInput): Promise<Product> {
    return productRepository.create(input);
  },

  getById(id: string): Promise<Product> {
    return findByIdOrFail(id);
  },

  async list(filters: ListProductsQuery): Promise<ProductListResponse> {
    const { active, search, page, pageSize } = filters;

    const { items, total } = await productRepository.findMany({
      active,
      search,
      page,
      pageSize,
    });

    return {
      data: items,
      meta: pageMeta(total, page, pageSize),
    };
  },

  async update(id: string, input: UpdateProductInput): Promise<Product> {
    await findByIdOrFail(id);
    return productRepository.update(id, input);
  },
};
