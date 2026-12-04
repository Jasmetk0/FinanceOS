import unittest
from adapter_runtime import validate_adapter_config, prompt_tokens, suite_actions


class Tokenizer:
    def apply_chat_template(self, messages, **kwargs):
        return [1, 2, 3]


class AdapterRuntimeTests(unittest.TestCase):
    def test_strict_lora_config(self):
        config = {"peft_type": "LORA", "task_type": "CAUSAL_LM", "r": 8, "lora_alpha": 16,
                  "lora_dropout": 0.0, "bias": "none", "target_modules": ["v_proj", "q_proj"]}
        validate_adapter_config(config, 8)
        for change in ({"r": 2}, {"use_dora": True}, {"auto_mapping": {"x": "y"}},
                       {"target_modules": ["all-linear"]}, {"modules_to_save": ["head"]}):
            with self.assertRaises(ValueError):
                validate_adapter_config({**config, **change}, 8)

    def test_no_prompt_truncation_or_overflow(self):
        self.assertEqual(prompt_tokens(Tokenizer(), "fixture", 7, 4), [1, 2, 3])
        with self.assertRaises(ValueError):
            prompt_tokens(Tokenizer(), "fixture", 6, 4)

    def test_explicit_fixed_suite_selection(self):
        self.assertEqual(suite_actions("development"), ("prompts", "bundles", 40))
        self.assertEqual(suite_actions("holdout"), ("holdout-prompts", "holdout-bundles", 10))
        with self.assertRaises(ValueError):
            suite_actions("arbitrary")
