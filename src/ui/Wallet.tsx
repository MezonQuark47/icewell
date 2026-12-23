import { useEffect, useRef, useState } from 'react';
import { useDAppKit, useWalletConnection, useWallets } from '@mysten/dapp-kit-react';
import { getLofi } from '../app/actions.ts';
import { faucet } from '../app/net.ts';
import type { Money } from '../app/useMoney.ts';
import { amount, short, trouble } from './format.ts';

export function Wallet({ money, open, setOpen, say, recount }: {
  money: Money;
  open: boolean;
  setOpen: (open: boolean) => void;
  say: (text: string) => void;
  recount: () => Promise<void>;
}) {
  const kit = useDAppKit();
  const wallets = useWallets();
  const { account, isConnecting } = useWalletConnection();
  const box = useRef<HTMLDialogElement>(null);
  const [wrong, setWrong] = useState('');

  useEffect(() => {
    if (open && !box.current!.open) box.current!.showModal();
    if (!open && box.current!.open) box.current!.close();
    if (open) setWrong('');
  }, [open]);

  async function connect(wallet: (typeof wallets)[number]) {
    setWrong('');
    try {
      await kit.connectWallet({ wallet });
      setOpen(false);
    } catch (error) {
      setWrong(trouble(error));
    }
  }

  async function sip() {
    setOpen(false);
    say('Waiting for your wallet');
    try {
      await getLofi(account!.address);
      await recount();
      say('1,000 test LOFI arrived');
      setTimeout(() => say(''), 3_000);
    } catch (error) {
      say(trouble(error));
      setTimeout(() => say(''), 5_000);
    }
  }

  return (
    <>
      <button type="button" className="wallet" onClick={() => setOpen(true)}>
        {account ? <>{short(account.address)}{money && <b>{amount(money.SUI, 'SUI')}</b>}</> : 'Connect wallet'}
      </button>
      <dialog ref={box} onClose={() => setOpen(false)} onClick={(event) => event.target === box.current && setOpen(false)}>
        <div>
          {account ? (
            <>
              <h2>Your wallet</h2>
              <p className="address">{account.address}</p>
              {money && <p>{amount(money.SUI, 'SUI')} and {amount(money.LOFI, 'LOFI')}</p>}
              <ul className="wallets">
                <li><a href={faucet(account.address)} target="_blank" rel="noreferrer">Get test SUI from the Sui faucet</a></li>
                <li><button type="button" onClick={sip}>Get 1,000 test LOFI</button></li>
                <li><button type="button" onClick={() => navigator.clipboard.writeText(account.address)}>Copy the address</button></li>
                <li><button type="button" onClick={() => { void kit.disconnectWallet(); setOpen(false); }}>Disconnect</button></li>
              </ul>
            </>
          ) : (
            <>
              <h2>Pick a wallet</h2>
              <p>Icewell runs on testnet. Set your wallet to testnet and use test coins only.</p>
              <ul className="wallets">
                {wallets.map((wallet) => (
                  <li key={wallet.name}>
                    <button type="button" disabled={isConnecting} onClick={() => connect(wallet)}>
                      <img src={wallet.icon} alt="" width="28" height="28" />
                      {wallet.name}
                    </button>
                  </li>
                ))}
              </ul>
              {wrong && <p className="wrong" role="alert">{wrong}</p>}
            </>
          )}
          <button type="button" className="line" onClick={() => setOpen(false)}>Close</button>
        </div>
      </dialog>
    </>
  );
}
