import { DomainError } from "../../../domain/errors/DomainError.js";
import { normalizeInput, USER_RULES } from "../../../domain/normalization/input-rules.js";
import type { IUserRepository } from "../../../domain/repositories/IUserRepository.js";

// O próprio usuário edita nome, e-mail e ramal; perfil, organização e empresa não mudam aqui
export class UpdateProfileUseCase {
  constructor(private userRepository: IUserRepository) {}

  async execute({
    userId,
    name,
    email,
    ramal,
  }: {
    userId: string;
    name: unknown;
    email: unknown;
    ramal: unknown;
  }) {
    if (typeof name !== "string" || typeof email !== "string") {
      throw new DomainError("Name and email are required");
    }
    if (ramal !== undefined && ramal !== null && typeof ramal !== "string") {
      throw new DomainError("Ramal must be a text");
    }

    // Mesmo padrão de texto do cadastro
    const { name: cleanName, email: cleanEmail } = normalizeInput({ name, email }, USER_RULES);
    const cleanRamal = (ramal ?? "").trim();

    if (cleanName.length < 2 || cleanName.length > 120) {
      throw new DomainError("Name must have between 2 and 120 characters");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new DomainError("User email is invalid");
    }
    if (cleanRamal.length > 40) {
      throw new DomainError("Ramal must have up to 40 characters");
    }

    const current = await this.userRepository.findById(userId);
    if (!current) {
      throw new DomainError("User not found");
    }

    // E-mail é o login: não pode ser de outra conta
    if (cleanEmail.toLowerCase() !== current.email.toLowerCase()) {
      const owner = await this.userRepository.findByEmail(cleanEmail);
      if (owner && owner.id !== userId) {
        throw new DomainError("Email already in use");
      }
    }

    return await this.userRepository.updateProfile(userId, {
      name: cleanName,
      email: cleanEmail,
      ramal: cleanRamal,
    });
  }
}
