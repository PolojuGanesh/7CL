import { Router } from "express";
import { Player } from "../models/Player.js";
import { parseObjectId } from "../middleware/validate.js";
import { AppError, asyncHandler } from "../utils/errors.js";
import { normalizePlayerInput } from "../utils/playerInput.js";

const router = Router();

router.get(
  "/players",
  asyncHandler(async (_request, response) => {
    const players = await Player.find({}).sort({ name: 1 });
    response.json({ players });
  }),
);

router.post(
  "/players",
  asyncHandler(async (request, response) => {
    const player = await Player.create(normalizePlayerInput(request.body));
    response.status(201).json({ player });
  }),
);

router.put(
  "/players/:playerId",
  asyncHandler(async (request, response) => {
    const playerId = parseObjectId(request.params.playerId, "playerId");
    const player = await Player.findByIdAndUpdate(
      playerId,
      normalizePlayerInput(request.body),
      { new: true, runValidators: true },
    );
    if (!player)
      throw new AppError(404, "Player not found.", "PLAYER_NOT_FOUND");
    response.json({ player });
  }),
);

router.patch(
  "/players/:playerId/archive",
  asyncHandler(async (request, response) => {
    const playerId = parseObjectId(request.params.playerId, "playerId");
    const player = await Player.findByIdAndUpdate(
      playerId,
      { active: false },
      { new: true, runValidators: true },
    );
    if (!player)
      throw new AppError(404, "Player not found.", "PLAYER_NOT_FOUND");
    response.json({ player });
  }),
);

export default router;
