import { Injectable, NotFoundException } from '@nestjs/common';
import { UserRepository } from '../../domain/repositories/user.repository.js';
import type { UserListItem } from '../../domain/entities/user-list-item.js';

/**
 * Un usuario con la misma forma que la lista (HAG-141), para las pantallas de detalle sin
 * depender de la primera página. 404 `USER_NOT_FOUND` si no existe o está eliminado.
 */
@Injectable()
export class GetUserUseCase {
  constructor(private readonly users: UserRepository) {}

  async execute(userId: string): Promise<UserListItem> {
    const user = await this.users.findUserListItem(userId);
    if (!user) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'USER_NOT_FOUND',
        message: 'Usuario no encontrado.',
      });
    }
    return user;
  }
}
