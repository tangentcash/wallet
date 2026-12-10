import { Box, Heading, Separator, Text } from "@radix-ui/themes";
import { useEffect } from "react";
import { AppData, useSsrPageMeta, type SsrPage } from "../core/app";

export default function TermsOfUsePage() {
  useEffect(() => {
    AppData.setTitle('Terms of use');
  }, []);
  return (
    <Box>
      <div className="card">
        <Box pt="2">
          <Heading>Tangent Terms of Use</Heading>
          <Text size="1">Effective Date: 15.08.2025</Text>
          <Box my="6">
            <Text>Welcome to Tangent! These Terms of Use ("Terms") govern your access to and use of the Tangent App software and any related services provided by Tangent through our website at https://tangent.cash or mobile application. By accessing or using any part of the Tangent services, you agree to be bound by these Terms.</Text>
          </Box>
          <Heading size="4">1. Acceptance of Terms</Heading>
          <Box my="4">
            <Text>These Terms constitute a legally binding agreement between you and Tangent. If you do not agree to these Terms, please do not access or use the Tangent services.</Text>
          </Box>
          <Heading size="4">2. Description of Services</Heading>
          <Box my="4">
            <Text>Tangent App service provides a decentralized wallet (Tangent Wallet) and a decentralized exchange (Tangent Exchange) that allow users to manage their cryptocurrency assets and trade them directly on the blockchain. Additionally, Tangent offers bridging functionality that enables users to transfer assets, such as Bitcoin, onto the Tangent blockchain and vice versa. The services are available both online through our website and offline through our mobile application.</Text>
          </Box>
          <Heading size="4">3. User Responsibilities</Heading>
          <Heading size="4" mt="2">3.1 Private Keys and Security</Heading>
          <Box my="4">
            <Text>You are solely responsible for managing your private keys and ensuring the security of your Tangent Wallet. Tangent will not have access to your private keys, and we cannot recover your funds if you lose access to your wallet. Always keep your private keys secure and never share them with anyone.</Text>
          </Box>
          <Heading size="4" mt="2">3.2 Compliance with Laws</Heading>
          <Box my="4">
            <Text>You are responsible for ensuring that your use of the Tangent Wallet, Tangent Exchange, and bridging functionality complies with all applicable laws and regulations in your jurisdiction. Tangent is a decentralized protocol, and we do not control or endorse any specific use of our services.</Text>
          </Box>
          <Heading size="4">4. Bridging Functionality</Heading>
          <Box my="4">
            <Text>The bridging functionality allows users to transfer assets between the Tangent blockchain and other blockchains, such as Bitcoin. This process involves locking assets on the source blockchain and minting equivalent assets on the Tangent blockchain. Users are responsible for understanding the risks associated with bridging, including but not limited to:</Text>
          </Box>
          <Box mt="2">
            <Text><b>Smart Contract Risks: </b>The bridging process relies on smart contracts, which may contain bugs or vulnerabilities.</Text>
          </Box>
          <Box mt="2">
            <Text><b>Liquidity Risks: </b>There may be periods of low liquidity on either side of the vault, affecting your ability to transfer assets.</Text>
          </Box>
          <Box mt="2">
            <Text><b>Counterparty Risks: </b>The bridging process involves interacting with other blockchains and their respective validators or miners.</Text>
          </Box>
          <Box mt="2" mb="4">
            <Text>Tangent does not guarantee the successful completion of any vault transaction, and we are not responsible for any losses incurred due to bridging activities.</Text>
          </Box>
          <Heading size="4">5. Decentralized Nature</Heading>
          <Box my="4">
            <Text>Tangent is a fully decentralized autonomous organization (DAO). We operate on a decentralized network, and no single entity controls the protocol. This means that Tangent does not have the ability to freeze, seize, or otherwise control your funds.</Text>
          </Box>
          <Heading size="4">6. Disclaimers</Heading>
          <Heading size="4" mt="2">6.1 No Warranty</Heading>
          <Box my="4">
            <Text>THE SERVICES ARE PROVIDED "AS IS" AND "AS AVAILABLE." TANGENT MAKES NO WARRANTIES, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO, WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND NON-INFRINGEMENT. WE DO NOT WARRANT THAT THE SERVICES WILL BE UNINTERRUPTED, TIMELY, SECURE, OR ERROR-FREE.</Text>
          </Box>
          <Heading size="4" mt="2">6.2 No Liability</Heading>
          <Box my="4">
            <Text>TANGENT SHALL NOT BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR EXEMPLARY DAMAGES ARISING OUT OF OR IN CONNECTION WITH YOUR USE OF THE SERVICES, EVEN IF WE HAVE BEEN ADVISED OF THE POSSIBILITY OF SUCH DAMAGES.</Text>
          </Box>
          <Heading size="4" mt="6">7. Changes to This Terms of Use Policy</Heading>
          <Box my="4">
            <Text>We may update this Terms of Use Policy from time to time. Any changes will be posted on this page with an updated effective date. We encourage you to review this Terms of Use Policy periodically to stay informed.</Text>
          </Box>
          <Heading size="4">8. Contact Information</Heading>
          <Box my="4">
            <Text>If you have any questions or concerns about these Terms or the Tangent services, please contact us at devs@tangent.cash by e-mail.</Text>
          </Box>
          <Box>
            <Separator my="6" size="4"></Separator>
          </Box>
          <Box>
            <Text>By using Tangent (https://tangent.cash), you acknowledge that you have read and understood this Terms of Use Policy and agree to its terms. Thank you for choosing our website!</Text>
          </Box>
        </Box>
      </div>
    </Box>
  );
}

export const ssr: SsrPage = {
  meta() {
    return useSsrPageMeta({
      title: 'Terms of Use',
      description: 'Terms of use of Tangent: the non-custodial wallet, decentralized exchange and blockchain explorer.',
      canonical: '/terms-of-use'
    });
  }
};
