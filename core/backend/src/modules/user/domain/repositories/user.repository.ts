import {
  CreateUserWithAccess,
  FailedLoginPolicy,
  User,
  UserAuthRecord,
  UserWithMembership,
} from '../entities/user.entity.js';
import type {
  OrganizationUserListScope,
  UserListItem,
} from '../entities/user-list-item.js';
import type { PaginatedResult } from '../../../../common/pagination/pagination.js';
import type { ListUsersQueryDto } from '../../presentation/dto/list-users.query.dto.js';

export abstract class UserRepository {
  abstract listUsers(query?: ListUsersQueryDto): Promise<PaginatedResult<UserListItem>>;
  /** Un usuario no eliminado con la forma de la lista; null si no existe o está eliminado. */
  abstract findUserListItem(userId: string): Promise<UserListItem | null>;
  abstract listUsersByOrganizationScope(
    scope: OrganizationUserListScope,
  ): Promise<UserListItem[]>;
  abstract emailExists(email: string): Promise<boolean>;

  abstract findAuthRecord(email: string): Promise<UserAuthRecord | null>;
  abstract findAuthRecordByUserId(userId: string): Promise<UserAuthRecord | null>;
  /** Devuelve true si este fallo alcanzó el máximo y bloqueó la cuenta. */
  abstract registerFailedLogin(userId: string, policy: FailedLoginPolicy): Promise<boolean>;
  abstract clearFailedLogins(userId: string): Promise<void>;
  abstract findCurrentSession(
    userId: string,
    membershipId: string,
    organizationId: string,
  ): Promise<UserAuthRecord | null>;

  /**
   * Usuario no borrado y las organizaciones de sus membresías no borradas (cualquier estado).
   * null si no existe o está borrado.
   */
  abstract findUserWithOrganizations(
    userId: string,
  ): Promise<{ user: User; organizationIds: string[] } | null>;

  abstract createUserWithMembership(
    data: CreateUserWithAccess,
  ): Promise<UserWithMembership>;
}
