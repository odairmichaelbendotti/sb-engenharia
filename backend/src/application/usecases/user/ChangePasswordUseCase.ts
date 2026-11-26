import type { IHashComparer } from "../../../domain/cryptography/HashComparer.js";
import type { IHashGenerator } from "../../../domain/cryptography/HashGenerator.js";
import { DomainError } from "../../../domain/errors/DomainError.js";
import type { IUserRepository } from "../../../domain/repositories/IUserRepository.js";

export const MIN_PASSWORD_LENGTH = 6;

// Troca de senha pelo próprio usuário: exige a senha atual
export class ChangePasswordUseCase {
  constructor(
    private userRepository: IUserRepository,
    private hashComparer: IHashComparer,
    private hashGenerator: IHashGenerator,
  ) {}

  async execute({
    userId,
    currentPassword,
    newPassword,
  }: {
    userId: string;
    currentPassword: unknown;
    newPassword: unknown;
  }) {
    if (typeof currentPassword !== "string" || typeof newPassword !== "string" || !currentPassword || !newPassword) {
      throw new DomainError("Current and new password are required");
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH || newPassword.length > 128) {
      throw new DomainError("New password must have at least 6 characters");
    }

    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new DomainError("User not found");
    }

    const valid = await this.hashComparer.compare({ password: currentPassword, hash: user.password });
    if (!valid) {
      throw new DomainError("Current password is incorrect");
    }
    if (currentPassword === newPassword) {
      throw new DomainError("New password must be different from the current one");
    }

    const hash = await this.hashGenerator.generate(newPassword);
    await this.userRepository.updatePassword(userId, hash);
  }
}
