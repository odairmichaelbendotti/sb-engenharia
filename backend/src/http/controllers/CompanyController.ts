import { type HttpRequest as Request, type HttpResponse as Response } from "../transport.js";
import { CreateCompanyUseCase } from "../../application/usecases/company/CreateCompanyUseCase.js";
import { DomainError } from "../../domain/errors/DomainError.js";
import type { ListCompaniesUseCase } from "../../application/usecases/company/ListCompaniesUseCase.js";
import type { DeleteCompanyUseCase } from "../../application/usecases/company/DeleteCompanyUseCase.js";
import type { UpdateCompanyUseCase } from "../../application/usecases/company/UpdateCompanyUseCase.js";
import type { CreateCompanyAccessUseCase } from "../../application/usecases/company/CreateCompanyAccessUseCase.js";

export class CompanyController {
  constructor(
    private createCompany: CreateCompanyUseCase,
    private listCompanies: ListCompaniesUseCase,
    private deleteCompany: DeleteCompanyUseCase,
    private updateCompany: UpdateCompanyUseCase,
    private createCompanyAccess: CreateCompanyAccessUseCase,
  ) {}

  async create(req: Request, res: Response) {
    const { name, cnpj, cep, city, state, address, phone, email } = req.body;
    try {
      const { user } = req;
      if (!user) throw new DomainError("User not found");

      const company = await this.createCompany.execute({
        user,
        name,
        cnpj,
        cep,
        city,
        state,
        address,
        phone,
        email,
      });
      res.status(201).json(company);
    } catch (error) {
      if (error instanceof DomainError) {
        res.status(400).json({ message: error.message });
      } else {
        res.status(500).json({ message: "Internal server error" });
      }
    }
  }
  async list(req: Request, res: Response) {
    try {
      const { user } = req;
      if (!user) throw new DomainError("User not found");

      const data = await this.listCompanies.execute(user);

      if (data.companies.length === 0)
        return res
          .status(204)
          .json({ message: "No companies registered in the system" });

      const companies = data.companies.map((company) => ({
        ...company,
        empenhos: company.empenhos.map((empenho) => ({
          ...empenho,
          totalPaid: empenho.totalPaid / 100,
        })),
      }));

      res.status(200).json({ ...data, companies: companies });
    } catch (error) {
      if (error instanceof DomainError) {
        res.status(400).json({ message: error.message });
      } else {
        res.status(500).json({ message: "Internal server error" });
      }
    }
  }
  async delete(req: Request, res: Response) {
    const { id } = req.params;

    if (Array.isArray(id) || !id) {
      return res.status(400).json({ message: "Invalid ID" });
    }

    try {
      const { user } = req;
      if (!user) throw new DomainError("User not found");

      await this.deleteCompany.execute({ id, user });
      return res.status(200).json({ message: "Company successfully deleted" });
    } catch (error) {
      if (error instanceof DomainError) {
        return res.status(400).json({ message: error.message });
      }
      return res.status(500).json({ message: "Internal server error" });
    }
  }
  async update(req: Request, res: Response) {
    const { id } = req.params;
    const { name, cnpj, cep, city, state, address, phone, email } = req.body;

    if (!id) {
      return res.status(400).json({ message: "Invalid ID" });
    }

    if (
      !name ||
      !cnpj ||
      !cep ||
      !city ||
      !state ||
      !address ||
      !phone ||
      !email
    ) {
      return res.status(400).json({ message: "All fields are required" });
    }

    const company = {
      name,
      cnpj,
      cep,
      city,
      state,
      address,
      phone,
      email,
    };

    if (Array.isArray(id) || !id) {
      return res.status(400).json({ message: "Invalid ID" });
    }

    try {
      const { user } = req;
      if (!user) throw new DomainError("User not found");

      const updatedCompany = await this.updateCompany.execute({ id, company, user });
      res.status(200).json(updatedCompany);
    } catch (error) {
      if (error instanceof DomainError) {
        res.status(400).json({ message: error.message });
      } else {
        res.status(500).json({ message: "Internal server error" });
      }
    }
  }
  async createAccess(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const { user } = req;
      if (!id || Array.isArray(id)) throw new DomainError("Invalid company id");
      if (!user) throw new DomainError("User not found");

      const { name, email } = req.body;

      const result = await this.createCompanyAccess.execute({
        user,
        companyId: id,
        name,
        email,
      });

      res.status(201).json({
        user: {
          id: result.user.id,
          name: result.user.name,
          email: result.user.email,
          role: result.user.role,
          company_id: result.user.company_id,
        },
        password: result.password,
      });
    } catch (error) {
      if (error instanceof DomainError) {
        return res.status(400).json({ message: error.message });
      }
      return res.status(500).json({ message: "Internal server error" });
    }
  }
}
