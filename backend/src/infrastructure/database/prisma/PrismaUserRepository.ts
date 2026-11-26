import { User } from "../../../domain/entities/User.js";
import { DomainError } from "../../../domain/errors/DomainError.js";
import type {
  IUserRepository,
  ListUserType,
  UnapprovedUserDTO,
  UpdateProfileType,
} from "../../../domain/repositories/IUserRepository.js";
import type { UserRole } from "../../../generated/prisma/enums.js";
import { prisma } from "../../prisma/prisma.js";

export class PrismaUserRepository implements IUserRepository {
  async findByEmail(email: string): Promise<User | null> {
    try {
      // Sem diferenciar maiúsculas: e-mails antigos podem ter sido gravados fora do padrão
      const user = await prisma.user.findFirst({
        where: { email: { equals: email, mode: "insensitive" } },
      });
      if (!user) {
        return null;
      }

      return new User({
        id: user.id,
        name: user.name,
        approved: user.approved,
        tenant_id: user.tenant_id,
        email: user.email,
        ramal: user.ramal,
        password: user.password,
        role: user.role,
        company_id: user.company_id,
      });
    } catch (err) {
      throw new DomainError("Server error");
    }
  }
  async findById(id: string): Promise<User | null> {
    try {
      const user = await prisma.user.findUnique({
        where: { id },
      });
      if (!user) {
        return null;
      }

      return new User({
        id: user.id,
        name: user.name,
        approved: user.approved,
        tenant_id: user.tenant_id,
        email: user.email,
        ramal: user.ramal,
        password: user.password,
        role: user.role,
        company_id: user.company_id,
      });
    } catch (err) {
      throw new DomainError("Server error");
    }
  }
  async create(user: User): Promise<User> {
    try {
      const newUser = await prisma.user.create({
        data: {
          name: user.name,
          tenant_id: user.tenant_id,
          email: user.email,
          ramal: user.ramal,
          password: user.password,
          approved: user.approved,
          role: user.role,
          company_id: user.company_id,
        },
      });

      return new User({
        id: newUser.id,
        name: newUser.name,
        approved: newUser.approved,
        tenant_id: newUser.tenant_id,
        email: newUser.email,
        ramal: newUser.ramal,
        password: newUser.password,
        role: newUser.role,
        company_id: newUser.company_id,
      });
    } catch (err) {
      throw new DomainError("Server error");
    }
  }
  async findUnapproved(): Promise<UnapprovedUserDTO[]> {
    return await prisma.user.findMany({
      where: {
        approved: false,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        approved: true,
        tenant_id: true,
        createdAt: true,
        tenant: { select: { name: true } },
      },
    });
  }
  async approve(userId: string): Promise<User> {
    return await prisma.user.update({
      where: { id: userId },
      data: {
        approved: true,
      },
    });
  }
  async disapprove(userId: string): Promise<void> {
    await prisma.user.delete({
      where: { id: userId },
    });
  }
  async list({ tenant_id, page }: ListUserType): Promise<User[]> {
    const pageSize = 10;
    const skip = (page - 1) * pageSize;

    if (tenant_id)
      return await prisma.user.findMany({
        where: { tenant_id },
        skip,
        take: pageSize,
      });
    return await prisma.user.findMany({ skip, take: pageSize });
  }
  async updateRole(userId: string, role: UserRole): Promise<User> {
    return await prisma.user.update({
      where: { id: userId },
      data: { role },
    });
  }
  async updateProfile(userId: string, { name, email, ramal }: UpdateProfileType): Promise<User> {
    try {
      const user = await prisma.$transaction(async (db) => {
        const updated = await db.user.update({
          where: { id: userId },
          data: { name, email, ramal, updatedAt: new Date() },
        });

        // Fiscal vinculado ao usuário guarda cópia do contato: mantém nome, e-mail e ramal em dia,
        // igual à atualização de ramal feita pela tela de fiscalização
        const contato = { nome: name, email: email.trim().toLowerCase(), ramal };
        const fiscais = await db.fiscal.findMany({ where: { user_id: userId } });
        for (const fiscal of fiscais) {
          // Sem mudança no contato: não gera histórico à toa
          if (fiscal.nome === contato.nome && fiscal.email === contato.email && fiscal.ramal === contato.ramal) continue;
          await db.fiscal.update({ where: { id: fiscal.id }, data: contato });
          await db.fiscalContrato.updateMany({ where: { fiscal_id: fiscal.id, ativo: true }, data: contato });
          await db.fiscalizacaoHistorico.create({
            data: {
              tenant_id: fiscal.tenant_id,
              fiscal_id: fiscal.id,
              acao: "FISCAL_ATUALIZADO",
              vigencia: new Date(),
              motivo: "Dados de contato atualizados pelo próprio usuário no perfil.",
              dados: {
                anterior: { nome: fiscal.nome, email: fiscal.email, ramal: fiscal.ramal, ativo: fiscal.ativo, user_id: userId },
                atual: { ...contato, ativo: fiscal.ativo, user_id: userId },
              },
              autor_id: updated.id,
              autorNome: updated.name,
              autorPerfil: updated.role,
            },
          });
        }
        return updated;
      });

      return new User({
        id: user.id,
        name: user.name,
        approved: user.approved,
        tenant_id: user.tenant_id,
        email: user.email,
        ramal: user.ramal,
        password: user.password,
        role: user.role,
        company_id: user.company_id,
      });
    } catch (err) {
      // E-mail único em User e em Fiscal (por unidade)
      if (typeof err === "object" && err !== null && "code" in err && err.code === "P2002") {
        throw new DomainError("Email already in use");
      }
      throw new DomainError("Failed to update profile");
    }
  }
  async updatePassword(userId: string, passwordHash: string): Promise<void> {
    try {
      await prisma.user.update({
        where: { id: userId },
        data: { password: passwordHash, updatedAt: new Date() },
      });
    } catch (err) {
      throw new DomainError("Failed to update password");
    }
  }
}
