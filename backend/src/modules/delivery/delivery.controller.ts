import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, UseGuards } from "@nestjs/common";
import {
  deliveryAreaEditSchema,
  deliveryAreasInputSchema,
  deliverySettingsInputSchema,
  type MemberProfile,
} from "@mesaflow/shared";
import type { z } from "zod";
import { CurrentMember, RequirePermission } from "../../auth/auth-context.js";
import { MemberGuard } from "../../auth/guards.js";
import { ZodValidationPipe } from "../../common/zod-validation.pipe.js";
import { ModuloGuard, RequireModule } from "../plan-limits/modulo.guard.js";
import { DeliveryService } from "./delivery.service.js";

const uuid = new ParseUUIDPipe({ version: "4" });

/** Tela Entrega. O pedido com entrega vem do cardápio online, então depende desse recurso no plano. */
@Controller("delivery")
@UseGuards(MemberGuard, ModuloGuard)
@RequireModule("storefront")
@RequirePermission("company.manage")
export class DeliveryController {
  constructor(private readonly delivery: DeliveryService) {}

  @Get()
  get(@CurrentMember() m: MemberProfile) {
    return this.delivery.get(m.company.id);
  }

  @Put()
  setEnabled(
    @CurrentMember() m: MemberProfile,
    @Body(new ZodValidationPipe(deliverySettingsInputSchema)) body: z.output<typeof deliverySettingsInputSchema>,
  ) {
    return this.delivery.setEnabled(m.company.id, body.enabled);
  }

  @Post("areas")
  add(
    @CurrentMember() m: MemberProfile,
    @Body(new ZodValidationPipe(deliveryAreasInputSchema)) body: z.output<typeof deliveryAreasInputSchema>,
  ) {
    return this.delivery.addAreas(m.company.id, body);
  }

  @Put("areas/:id")
  update(
    @CurrentMember() m: MemberProfile,
    @Param("id", uuid) id: string,
    @Body(new ZodValidationPipe(deliveryAreaEditSchema)) body: z.output<typeof deliveryAreaEditSchema>,
  ) {
    return this.delivery.updateArea(m.company.id, id, body);
  }

  @Delete("areas/:id")
  remove(@CurrentMember() m: MemberProfile, @Param("id", uuid) id: string) {
    return this.delivery.removeArea(m.company.id, id);
  }
}
