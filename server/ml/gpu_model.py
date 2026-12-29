"""A neural network for the chat's text classifiers that trains on a GPU.

train.py compares it with the scikit-learn models when PyTorch is
installed. It runs on an NVIDIA GPU through CUDA when there is one (a
workstation, the Docker image in ml/Dockerfile.gpu, or a Run:AI job in
deploy/runai/), on Apple silicon through MPS, and on the CPU otherwise.

    TRAIN_DEVICE=auto|cuda|mps|cpu   which to use (default auto)

It has the scikit-learn interface (fit, predict, predict_proba, classes_),
so train.py scores it the same way as every other model.
"""

import os

import numpy as np
import torch
from torch import nn


def pick_device():
    wanted = os.environ.get("TRAIN_DEVICE", "auto").lower()
    if wanted == "cuda" and not torch.cuda.is_available():
        raise RuntimeError("TRAIN_DEVICE=cuda, but no CUDA GPU is visible (check nvidia-smi and the container's GPU access)")
    if wanted in ("cuda", "mps", "cpu"):
        return torch.device(wanted)
    if torch.cuda.is_available():
        return torch.device("cuda")
    if torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


DEVICE = pick_device()


def describe_device():
    """What the model card records about where it trained."""
    if DEVICE.type == "cuda":
        index = torch.cuda.current_device()
        return {"device": "cuda", "gpu": torch.cuda.get_device_name(index), "gpus": torch.cuda.device_count(), "cuda": torch.version.cuda}
    return {"device": DEVICE.type}


class TorchMLP:
    """Two hidden layers with dropout, trained full-batch with AdamW."""

    def __init__(self, hidden=(256, 64), dropout=0.3, epochs=160, lr=3e-3, weight_decay=1e-4, seed=7):
        self.hidden, self.dropout, self.epochs = hidden, dropout, epochs
        self.lr, self.weight_decay, self.seed = lr, weight_decay, seed

    @staticmethod
    def _tensor(x):
        dense = x.toarray() if hasattr(x, "toarray") else np.asarray(x)
        return torch.as_tensor(dense, dtype=torch.float32, device=DEVICE)

    def fit(self, x, y):
        torch.manual_seed(self.seed)
        self.classes_ = np.array(sorted(set(y)))
        index = {label: i for i, label in enumerate(self.classes_)}
        targets = torch.as_tensor([index[label] for label in y], device=DEVICE)
        inputs = self._tensor(x)

        layers, width = [], inputs.shape[1]
        for size in self.hidden:
            layers += [nn.Linear(width, size), nn.ReLU(), nn.Dropout(self.dropout)]
            width = size
        self.net = nn.Sequential(*layers, nn.Linear(width, len(self.classes_))).to(DEVICE)

        # Rare labels count as much as common ones, like class_weight="balanced"
        counts = torch.bincount(targets, minlength=len(self.classes_)).float()
        loss_fn = nn.CrossEntropyLoss(weight=counts.sum() / (len(counts) * counts.clamp(min=1)))
        optimizer = torch.optim.AdamW(self.net.parameters(), lr=self.lr, weight_decay=self.weight_decay)

        self.net.train()
        for _ in range(self.epochs):
            optimizer.zero_grad()
            loss = loss_fn(self.net(inputs), targets)
            loss.backward()
            optimizer.step()
        return self

    def predict_proba(self, x):
        self.net.eval()
        with torch.no_grad():
            return torch.softmax(self.net(self._tensor(x)), dim=1).cpu().numpy()

    def predict(self, x):
        return self.classes_[self.predict_proba(x).argmax(axis=1)]
