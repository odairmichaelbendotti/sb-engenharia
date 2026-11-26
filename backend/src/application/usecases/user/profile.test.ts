import { describe, expect, it } from "vitest";
import { User } from "../../../domain/entities/User.js";
import type { IUserRepository, UpdateProfileType } from "../../../domain/repositories/IUserRepository.js";
import { UpdateProfileUseCase } from "./UpdateProfileUseCase.js";
import { ChangePasswordUseCase } from "./ChangePasswordUseCase.js";

// Repositório em memória só com o que os casos de uso de perfil usam
function memoryRepository(users: User[]) {
  const saved: { profile?: UpdateProfileType; password?: string } = {};
  const repository = {
    findById: async (id: string) => users.find((u) => u.id === id) ?? null,
    findByEmail: async (email: string) => users.find((u) => u.email.toLowerCase() === email.toLowerCase()) ?? null,
    updateProfile: async (id: string, data: UpdateProfileType) => {
      saved.profile = data;
      const current = users.find((u) => u.id === id)!;
      return new User({ ...current, ...data });
    },
    updatePassword: async (_id: string, hash: string) => {
      saved.password = hash;
    },
  } as unknown as IUserRepository;
  return { repository, saved };
}

const base = { tenant_id: "t1", approved: true, role: "ENGENHARIA" as const, password: "hash:secret1" };
const ana = new User({ ...base, id: "u1", name: "Ana Souza", email: "ana@bafl.mil.br", ramal: "5174" });
const bruno = new User({ ...base, id: "u2", name: "Bruno Lima", email: "bruno@bafl.mil.br" });

// Hash falso: "hash:" + senha
const hasher = {
  compare: async ({ password, hash }: { password: string; hash: string }) => hash === `hash:${password}`,
  generate: async (password: string) => `hash:${password}`,
};

describe("UpdateProfileUseCase", () => {
  it("normaliza e grava nome, e-mail e ramal", async () => {
    const { repository, saved } = memoryRepository([ana, bruno]);
    await new UpdateProfileUseCase(repository).execute({
      userId: "u1",
      name: "  ana   PAULA souza ",
      email: " Ana.Paula@BAFL.mil.br ",
      ramal: " 5175 ",
    });
    expect(saved.profile).toEqual({ name: "Ana Paula Souza", email: "ana.paula@bafl.mil.br", ramal: "5175" });
  });

  it("barra e-mail de outra conta", async () => {
    const { repository } = memoryRepository([ana, bruno]);
    await expect(
      new UpdateProfileUseCase(repository).execute({ userId: "u1", name: "Ana", email: "BRUNO@bafl.mil.br", ramal: "" }),
    ).rejects.toThrow("Email already in use");
  });

  it("aceita manter o próprio e-mail", async () => {
    const { repository, saved } = memoryRepository([ana, bruno]);
    await new UpdateProfileUseCase(repository).execute({ userId: "u1", name: "Ana", email: "ana@bafl.mil.br", ramal: "" });
    expect(saved.profile?.email).toBe("ana@bafl.mil.br");
  });

  it("barra e-mail inválido e nome vazio", async () => {
    const { repository } = memoryRepository([ana]);
    const useCase = new UpdateProfileUseCase(repository);
    await expect(useCase.execute({ userId: "u1", name: "Ana", email: "ana@", ramal: "" })).rejects.toThrow("User email is invalid");
    await expect(useCase.execute({ userId: "u1", name: " ", email: "ana@bafl.mil.br", ramal: "" })).rejects.toThrow(
      "Name must have between 2 and 120 characters",
    );
  });
});

describe("ChangePasswordUseCase", () => {
  it("troca a senha com a senha atual correta", async () => {
    const { repository, saved } = memoryRepository([ana]);
    await new ChangePasswordUseCase(repository, hasher, hasher).execute({
      userId: "u1",
      currentPassword: "secret1",
      newPassword: "novaSenha",
    });
    expect(saved.password).toBe("hash:novaSenha");
  });

  it("barra senha atual errada, senha curta e senha repetida", async () => {
    const { repository, saved } = memoryRepository([ana]);
    const useCase = new ChangePasswordUseCase(repository, hasher, hasher);
    await expect(useCase.execute({ userId: "u1", currentPassword: "errada", newPassword: "novaSenha" })).rejects.toThrow(
      "Current password is incorrect",
    );
    await expect(useCase.execute({ userId: "u1", currentPassword: "secret1", newPassword: "123" })).rejects.toThrow(
      "New password must have at least 6 characters",
    );
    await expect(useCase.execute({ userId: "u1", currentPassword: "secret1", newPassword: "secret1" })).rejects.toThrow(
      "New password must be different from the current one",
    );
    expect(saved.password).toBeUndefined();
  });
});
