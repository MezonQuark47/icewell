import { createDAppKit } from '@mysten/dapp-kit-react';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import type { Deployment } from '../chain/deployment.ts';
import testnet from '../chain/testnet.json';

// `npm run seed` points the development server at a local network instead.
export const deployment = (
  import.meta.env.VITE_DEPLOYMENT ? JSON.parse(import.meta.env.VITE_DEPLOYMENT) : testnet
) as Deployment;

export const client = new SuiGrpcClient({ network: deployment.network, baseUrl: deployment.rpc });

export const dAppKit = createDAppKit({
  networks: [deployment.network],
  createClient: () => client,
  slushWalletConfig: { appName: 'Icewell' },
  enableBurnerWallet: import.meta.env.DEV,
});

declare module '@mysten/dapp-kit-react' {
  interface Register {
    dAppKit: typeof dAppKit;
  }
}

export const faucet = (address = '') => `https://faucet.sui.io/${address && `?address=${address}`}`;

export const explorer = (kind: 'object' | 'tx' | 'account', id: string) =>
  `https://suiscan.xyz/${deployment.network}/${kind}/${id}`;
