"""UVDoc's network, from the weights its authors publish to what the app ships (decision 0055).

UVDoc: Neural Grid-based Document Unwarping, Verhoeven, Magne, Sorkine-Hornung, 2023.
https://github.com/tanguymagne/UVDoc (MIT, see LICENSE)

    python convert.py best_model.pkl uvdoc.onnx

Only what flattens a page is kept: the grid of points, not the shape in space.
Each batch normalisation goes into the convolution before it, and the weights
are held on one byte, with one scale per channel: 8 MB instead of 32.
Needs numpy and onnx; the weights are read without running anything of theirs.
"""

import io
import pickle
import sys
import zipfile
from collections import OrderedDict

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

WIDTH, HEIGHT = 488, 712


def read(path):
    archive = zipfile.ZipFile(path)
    root = next(n for n in archive.namelist() if n.endswith("data.pkl"))[: -len("data.pkl")]
    kinds = {"FloatStorage": np.float32, "LongStorage": np.int64}

    def tensor(storage, offset, size, stride, *_):
        kind, key = storage
        flat = np.frombuffer(archive.read(f"{root}data/{key}"), dtype=kinds[kind])
        return np.lib.stride_tricks.as_strided(flat[offset:], size, [s * flat.itemsize for s in stride]).copy()

    class Reader(pickle.Unpickler):
        def find_class(self, module, name):
            if (module, name) == ("collections", "OrderedDict"):
                return OrderedDict
            if (module, name) == ("torch._utils", "_rebuild_tensor_v2"):
                return tensor
            if module == "torch" and name in kinds:
                return name
            raise pickle.UnpicklingError(f"{module}.{name}")

        def persistent_load(self, saved):
            return saved[1], saved[2]

    return Reader(io.BytesIO(archive.read(f"{root}data.pkl"))).load()["model_state"]


def build(weights, small=True):
    nodes, kept = [], []
    count = 0

    def add(kind, inputs, **how):
        nonlocal count
        count += 1
        nodes.append(helper.make_node(kind, inputs, [f"t{count}"], **how))
        return f"t{count}"

    def held(name, value):
        kept.append(numpy_helper.from_array(value, name))
        return name

    def convolution(x, name, norm=None, stride=1, dilation=1, reflect=False):
        w, b = weights[f"{name}.weight"], weights.get(f"{name}.bias")
        b = np.zeros(w.shape[0], np.float32) if b is None else b
        if norm:
            scale = weights[f"{norm}.weight"] / np.sqrt(weights[f"{norm}.running_var"] + 1e-5)
            w = w * scale[:, None, None, None]
            b = (b - weights[f"{norm}.running_mean"]) * scale + weights[f"{norm}.bias"]
        pad = dilation * (w.shape[2] // 2)
        if reflect:
            x = add("Pad", [x, held(f"{name}.pad", np.array([0, 0, pad, pad, 0, 0, pad, pad], np.int64))], mode="reflect")
            pad = 0
        if small:
            scale = np.abs(w).max(axis=(1, 2, 3), keepdims=True) / 127
            scale[scale == 0] = 1
            bytes_ = held(f"{name}.w", np.round(w / scale).astype(np.int8))
            # Worked out once, when the network is opened.
            w = add("Mul", [add("Cast", [bytes_], to=TensorProto.FLOAT), held(f"{name}.s", scale.astype(np.float32))])
        else:
            w = held(f"{name}.w", w.astype(np.float32))
        return add("Conv", [x, w, held(f"{name}.b", b.astype(np.float32))], strides=[stride] * 2, dilations=[dilation] * 2, pads=[pad] * 4)

    def relu(x):
        return add("Relu", [x])

    x = "photo"
    for i in (0, 3):
        x = relu(convolution(x, f"resnet_head.{i}", f"resnet_head.{i + 1}", stride=2))
    for layer, (blocks, stride) in enumerate([(3, 1), (4, 2), (6, 2)], 1):
        for i in range(blocks):
            at = f"resnet_down.layer{layer}.{i}"
            first = i == 0
            only = "" if first else ".0"
            aside = convolution(x, f"{at}.downsample.0", f"{at}.downsample.1", stride=stride) if f"{at}.downsample.0.weight" in weights else x
            y = relu(convolution(x, f"{at}.conv1{only}", f"{at}.bn1", stride=stride if first else 1, dilation=1 if first else 3))
            y = convolution(y, f"{at}.conv2{only}", f"{at}.bn2", dilation=1 if first else 3)
            x = relu(add("Add", [y, aside]))
    wide = []
    for i, dilations in enumerate([[1], [2], [5], [8, 3, 2], [12, 7, 4], [18, 12, 6]], 1):
        y = x
        for j, dilation in enumerate(dilations):
            y = relu(convolution(y, f"bridge_{i}.0.{j}" if len(dilations) == 1 else f"bridge_{i}.{j}.0", f"bridge_{i}.0.{j + 1}" if len(dilations) == 1 else f"bridge_{i}.{j}.1", dilation=dilation))
        wide.append(y)
    x = relu(convolution(add("Concat", wide, axis=1), "bridge_concat.0", "bridge_concat.1"))
    out = "out_point_positions2D"
    x = convolution(x, f"{out}.0", f"{out}.1", reflect=True)
    x = add("PRelu", [x, held("slope", weights[f"{out}.2.weight"].reshape(-1, 1, 1).astype(np.float32))])
    x = convolution(x, f"{out}.3", reflect=True)
    nodes[-1].output[0] = "grid"

    graph = helper.make_graph(
        nodes,
        "uvdoc",
        [helper.make_tensor_value_info("photo", TensorProto.FLOAT, [1, 3, HEIGHT, WIDTH])],
        [helper.make_tensor_value_info("grid", TensorProto.FLOAT, [1, 2, 45, 31])],
        kept,
    )
    model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 17)], ir_version=8)
    onnx.checker.check_model(model, full_check=True)
    return model


if __name__ == "__main__":
    onnx.save(build(read(sys.argv[1])), sys.argv[2])
