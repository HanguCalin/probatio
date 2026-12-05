"""Calibration candidates for tests: the committed weights file with a change applied."""

import copy
import json

from scoring import WEIGHTS_PATH, Weights, parse_weights

RAW = json.loads(WEIGHTS_PATH.read_text(encoding="utf-8"))


def weights_with(change) -> Weights:
    raw = copy.deepcopy(RAW)
    change(raw)
    return parse_weights(raw)
