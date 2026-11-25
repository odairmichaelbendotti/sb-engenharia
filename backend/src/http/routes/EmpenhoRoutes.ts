import { EndpointRegistry } from "../transport.js";
import { PrismaEmpenhoRepository } from "../../infrastructure/database/prisma/PrismaEmpenhoRepository.js";
import { CreateEmpenhoUseCase } from "../../application/usecases/empenho/CreateEmpenhoUseCase.js";
import { EmpenhoController } from "../controllers/EmpenhoController.js";
import { ListEmpenhosUseCase } from "../../application/usecases/empenho/ListEmpenhosUseCase.js";
import { DeleteEmpenhoUseCase } from "../../application/usecases/empenho/DeleteEmpenhoUseCase.js";
import { AuthMiddleware } from "../middleware/AuthMiddleware.js";
import { TokenGenerator } from "../../infrastructure/cryptography/TokenGenerator.js";
import { PrismaUserRepository } from "../../infrastructure/database/prisma/PrismaUserRepository.js";
import { UpdateEmpenhoUseCase } from "../../application/usecases/empenho/UpdateEmpenhoUseCase.js";
import { PrismaContratoRepository } from "../../infrastructure/database/prisma/PrismaContratoRepository.js";
import { UpdateStatusEmpenhoUseCase } from "../../application/usecases/empenho/UpdateEmpenhoStatusUseCase.js";
import { RequireDomainAccess } from "../middleware/RequireDomainAccess.js";

export const EmpenhoRoutes = new EndpointRegistry();

const repository = new PrismaEmpenhoRepository();
const contratoRepository = new PrismaContratoRepository();
const createEmpenhoUseCase = new CreateEmpenhoUseCase(repository, contratoRepository);
const listEmpenhosUseCase = new ListEmpenhosUseCase(repository);
const deleteEmpenhoUseCase = new DeleteEmpenhoUseCase(repository);
const updateEmpenhoUseCase = new UpdateEmpenhoUseCase(
  repository,
  contratoRepository,
);
const updateStatusEmpenhoUseCase = new UpdateStatusEmpenhoUseCase(repository, contratoRepository);
const empenhoController = new EmpenhoController(
  createEmpenhoUseCase,
  listEmpenhosUseCase,
  deleteEmpenhoUseCase,
  updateEmpenhoUseCase,
  updateStatusEmpenhoUseCase,
);
const token = new TokenGenerator();
const userRepository = new PrismaUserRepository();
const authMiddleware = new AuthMiddleware(token, userRepository);

const requireDomainAccess = new RequireDomainAccess();

EmpenhoRoutes.post(
  "/empenho/create",
  authMiddleware.handle,
  requireDomainAccess.handle("administrativo", "edit"),
  (req, res) => empenhoController.create(req, res),
);

EmpenhoRoutes.get(
  "/empenho/list",
  authMiddleware.handle,
  requireDomainAccess.handle("administrativo", "view"),
  (req, res) => empenhoController.list(req, res),
);

EmpenhoRoutes.delete(
  "/empenho/delete/:empenhoId",
  authMiddleware.handle,
  requireDomainAccess.handle("administrativo", "edit"),
  (req, res) => empenhoController.delete(req, res),
);

EmpenhoRoutes.put(
  "/empenho/update/:empenhoId",
  authMiddleware.handle,
  requireDomainAccess.handle("administrativo", "edit"),
  (req, res) => empenhoController.update(req, res),
);

EmpenhoRoutes.put(
  "/empenho/update-status/:empenhoId",
  authMiddleware.handle,
  requireDomainAccess.handle("administrativo", "edit"),
  (req, res) => empenhoController.updateStatus(req, res),
);
