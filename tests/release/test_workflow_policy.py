"""Offline trigger/privilege contracts; no GitHub or registry writes."""
import pathlib
import unittest
import yaml

ROOT = pathlib.Path(__file__).resolve().parents[2]
# BaseLoader deliberately preserves the YAML key `on` instead of YAML 1.1 booleans.
def workflow(name):
    return yaml.load((ROOT / '.github/workflows' / name).read_text(), Loader=yaml.BaseLoader)

class WorkflowPolicy(unittest.TestCase):
    def test_validation_action_runtimes_and_app_version(self):
        # Node20 action majors cause warnings even when app tests use Node22.
        minimum = {'actions/checkout': 7, 'actions/setup-node': 7,
                   'actions/setup-python': 6, 'actions/upload-artifact': 7,
                   'actions/download-artifact': 8, 'actions/github-script': 8,
                   'docker/setup-buildx-action': 4, 'docker/setup-qemu-action': 4,
                   'docker/login-action': 4, 'docker/build-push-action': 7}
        for path in (ROOT / '.github/workflows').glob('*.yml'):
            if path.name == 'stale.yml':  # Separate SPEC39 / PR40.
                continue
            doc = workflow(path.name)
            for job in doc.get('jobs', {}).values():
                for step in job.get('steps', []):
                    action, _, ref = step.get('uses', '').partition('@')
                    if action in minimum:
                        self.assertTrue(ref.startswith('v'), (path.name, action, ref))
                        self.assertGreaterEqual(int(ref[1:].split('.')[0]), minimum[action], (path.name, action))
                    if action == 'actions/setup-node':
                        self.assertEqual(str(step['with']['node-version']).split('.')[0], '22')
                    if action == 'actions/upload-artifact':
                        self.assertNotEqual(step.get('with', {}).get('archive'), 'false')
                    if action == 'actions/download-artifact':
                        self.assertNotIn(step.get('with', {}).get('digest-mismatch', 'error'), ['ignore', 'warn', 'info'])

    def test_automatic_build_cannot_publish(self):
        doc = workflow('docker-build-push.yml')
        self.assertEqual(set(doc['on']), {'pull_request', 'push'})
        self.assertEqual(doc['permissions'], {'contents': 'read'})
        steps = doc['jobs']['build']['steps']
        self.assertFalse(any('login-action' in s.get('uses', '') for s in steps))
        builds = [s for s in steps if 'build-push-action' in s.get('uses', '')]
        self.assertEqual(len(builds), 1)
        self.assertEqual(builds[0]['with']['push'], 'false')

    def test_only_manual_path_has_write_access_and_environment(self):
        doc = workflow('manualPush.yml')
        self.assertEqual(set(doc['on']), {'workflow_dispatch'})
        self.assertEqual(doc['on']['workflow_dispatch']['inputs']['latest']['default'], 'false')
        self.assertNotIn('default', doc['on']['workflow_dispatch']['inputs']['tag'])
        self.assertEqual(doc['jobs']['preflight']['permissions'], {'contents': 'read', 'actions': 'read'})
        job = doc['jobs']['publish']
        self.assertEqual(job['needs'], 'preflight')
        self.assertEqual(job['environment'], 'ghcr-release')
        self.assertEqual(job['permissions']['packages'], 'write')
        steps = job['steps']
        gate = next(i for i,s in enumerate(steps) if 'registry-tags' in s.get('with', {}).get('script', ''))
        login = next(i for i,s in enumerate(steps) if 'login-action' in s.get('uses', ''))
        build = next(i for i,s in enumerate(steps) if 'build-push-action' in s.get('uses', ''))
        self.assertLess(gate, login)
        self.assertLess(login, build)
        self.assertEqual(steps[login]['with']['registry'], 'ghcr.io')
        self.assertEqual(steps[build]['with']['push'], 'true')
        self.assertTrue(any(s.get('with', {}).get('ref') == '${{ needs.preflight.outputs.sha }}' for s in steps[gate+1:login]))

    def test_rename_preserves_package_and_repository_gates(self):
        manual = workflow('manualPush.yml')
        model = workflow('model-regression.yml')
        identity = "github.repository_owner == 'BMWfan' && github.repository_id == '1356851836'"
        self.assertEqual(manual['jobs']['preflight']['if'],
                         identity + " && github.ref == 'refs/heads/main'")
        self.assertEqual(model['jobs']['measure']['if'],
                         identity + ' && github.run_attempt == 1 && github.sha == inputs.reviewed_sha')
        publish = manual['jobs']['publish']
        self.assertEqual(publish['needs'], 'preflight')
        gate = next(s['with']['script'] for s in publish['steps']
                    if 'registry-tags' in s.get('with', {}).get('script', ''))
        self.assertIn("const image = 'bmwfan/paperless-ai';", gate)
        self.assertIn("requireAbsent(image,", gate)
        self.assertIn("core.exportVariable('RELEASE_IMAGE', `ghcr.io/${image}`);", gate)
        self.assertNotIn('context.repo.repo', gate)

    def test_model_measurement_is_manual_and_secret_is_step_scoped(self):
        doc = workflow('model-regression.yml')
        self.assertEqual(set(doc['on']), {'workflow_dispatch'})
        self.assertEqual(doc['permissions'], {'contents': 'read'})
        job = doc['jobs']['measure']
        self.assertEqual(job['environment'], 'model-regression')
        self.assertIn('github.sha == inputs.reviewed_sha', job['if'])
        steps = job['steps']
        self.assertEqual(steps[1]['with']['ref'], '${{ github.sha }}')
        self.assertEqual(steps[1]['with']['persist-credentials'], 'false')
        secret_steps = [step for step in steps if 'secrets.' in str(step)]
        self.assertEqual(len(secret_steps), 1)
        self.assertEqual(secret_steps[0]['run'], 'node --import tsx test/helpers/runModelRegression.ts')

    def test_gpt41_confirmation_keeps_protection_and_read_only_archiving(self):
        doc = workflow('model-regression.yml')
        self.assertIn('amount-scope-confirmation-gpt41', doc['on']['workflow_dispatch']['inputs']['mode']['options'])
        job = doc['jobs']['measure']
        self.assertIn('github.run_attempt == 1', job['if'])
        self.assertIn('MODEL_REGRESSION_APPROVED_SHA', str(job['steps'][0]))
        uploads = [s for s in job['steps'] if 'upload-artifact' in s.get('uses', '')]
        self.assertTrue(all(s['with']['retention-days'] == '90' for s in uploads))
        audit = next(s for s in job['steps'] if 'audit-amount-report.mjs' in s.get('run', ''))
        self.assertIn('always()', audit['if'])
        self.assertIn('--gpt41', audit['run'])
        self.assertNotIn('secrets.', str(audit))

    def test_live_currency_v2_keeps_manual_gate_and_source_preservation(self):
        doc = workflow('model-regression.yml')
        self.assertIn('currency-stages-v2', doc['on']['workflow_dispatch']['inputs']['mode']['options'])
        self.assertEqual(doc['permissions'], {'contents': 'read'})
        job = doc['jobs']['measure']
        self.assertEqual(job['environment'], 'model-regression')
        self.assertIn('github.run_attempt == 1', job['if'])
        steps = job['steps']
        source = next(s for s in steps if s.get('with', {}).get('path') == 'model-regression-report.json')
        audit = next(s for s in steps if 'audit-currency-live.mjs' in s.get('run', ''))
        self.assertLess(steps.index(source), steps.index(audit))
        self.assertEqual(source['if'], 'always()')
        self.assertIn('always()', audit['if'])
        self.assertIn("inputs.mode == 'currency-stages-v2'", audit['if'])
        self.assertIn('--emit-source', audit['run'])
        self.assertNotIn('secrets.', str(audit))
        self.assertTrue(any('currency-live-cli.test.ts' in s.get('run', '') for s in steps))
        self.assertEqual(sum('secrets.' in str(s) for s in steps), 1)

    def test_discord_removed_and_main_is_actually_tested(self):
        self.assertFalse((ROOT / '.github/workflows/release-to-discord.yml').exists())
        self.assertIn('main', workflow('learning-e2e.yml')['on']['push']['branches'])
        self.assertEqual(workflow('learning-e2e.yml')['permissions'], {'contents': 'read'})
        for path in (ROOT / '.github/workflows').glob('*.yml'):
            text = path.read_text()
            self.assertNotIn('DISCORD_WEBHOOK', text)
            self.assertNotIn('DOCKER_PASSWORD', text)
            if path.name != 'manualPush.yml':
                self.assertNotIn('push: true', text)
                self.assertNotIn('packages: write', text)

if __name__ == '__main__':
    unittest.main()
