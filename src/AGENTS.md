# src rules

- Text scales with the iPhone text-size setting via `installDynamicType` (src/lib/dynamicType.ts, cap 1.35×): size text in rem, never px, and never fade text tokens with `/NN` (fails contrast).
