const { spawn } = require('child_process');
const readline = require('readline');

const currentArch = process.arch === 'x64' ? 'x64' : 'arm64';

const options = [
  {
    key: '1',
    label: `Current machine (${currentArch})`,
    value: currentArch,
  },
  {
    key: '2',
    label: 'Apple Silicon (arm64)',
    value: 'arm64',
  },
  {
    key: '3',
    label: 'Intel (x64)',
    value: 'x64',
  },
];

function resolveTargetArch(input) {
  if (!input) return null;

  const normalized = input.trim().toLowerCase();
  const directMatch = options.find(
    (option) =>
      option.key === normalized ||
      option.value === normalized ||
      option.label.toLowerCase() === normalized,
  );

  return directMatch ? directMatch.value : null;
}

function promptForTargetArch() {
  const explicitArch =
    resolveTargetArch(process.argv[2]) ||
    resolveTargetArch(process.env.PACKAGE_MAC_ARCH);

  if (explicitArch) {
    return Promise.resolve(explicitArch);
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    return Promise.resolve(currentArch);
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  console.log('\n[package:mac] Select target architecture:');
  options.forEach((option) => {
    console.log(`  ${option.key}) ${option.label}`);
  });

  return new Promise((resolve) => {
    rl.question(
      `\nEnter choice (default ${currentArch === 'arm64' ? '1' : '1'}): `,
      (answer) => {
        rl.close();
        resolve(resolveTargetArch(answer) || currentArch);
      },
    );
  });
}

function createSteps(targetArch) {
  return [
    {
      label: 'Cleaning previous build output',
      command: 'npx',
      args: ['ts-node', './.erb/scripts/clean.js', 'dist'],
    },
    {
      label: 'Building main and renderer bundles',
      command: 'npm',
      args: ['run', 'build'],
    },
    {
      label: `Packaging macOS app bundle (${targetArch})`,
      command: 'npx',
      args: [
        'electron-builder',
        'build',
        '--publish',
        'never',
        '--mac',
        'zip',
        '--arm64',
      ],
    },
    {
      label: 'Rebuilding renderer DLL',
      command: 'npm',
      args: ['run', 'build:dll'],
    },
  ].map((step) => {
    if (step.command !== 'electron-builder') return step;

    return {
      ...step,
      args:
        targetArch === 'x64'
          ? [
              'electron-builder',
              'build',
              '--publish',
              'never',
              '--mac',
              'zip',
              '--x64',
            ]
          : [
              'electron-builder',
              'build',
              '--publish',
              'never',
              '--mac',
              'zip',
              '--arm64',
            ],
    };
  });
}

function runStep(steps, index) {
  if (index >= steps.length) {
    console.log('\n[package:mac] Complete');
    return Promise.resolve();
  }

  const step = steps[index];
  console.log(`\n[package:mac] ${index + 1}/${steps.length}: ${step.label}`);

  return new Promise((resolve, reject) => {
    const child = spawn(step.command, step.args, {
      stdio: 'inherit',
      shell: true,
      env: process.env,
    });

    child.on('exit', (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(`${step.command} exited with code ${code}`));
    });

    child.on('error', reject);
  }).then(() => runStep(steps, index + 1));
}

promptForTargetArch()
  .then((targetArch) => {
    console.log(`[package:mac] Target architecture: ${targetArch}`);
    return runStep(createSteps(targetArch), 0);
  })
  .catch((error) => {
    console.error('\n[package:mac] Failed:', error.message);
    process.exit(1);
  });
