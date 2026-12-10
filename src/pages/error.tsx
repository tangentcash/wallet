import { mdiListStatus } from "@mdi/js";
import { Box, Callout, Flex, Heading, Text } from "@radix-ui/themes";
import Icon from "../components/icon";
import { useEffect } from "react";
import { AppData, useSsrPageMeta, type SsrPage } from "../core/app";

export default function HypePage() {
  useEffect(() => {
    AppData.setTitle('Page not found');
  }, []);
  return (
    <Box>
      <Flex align="center" justify="center" mb="3" gap="2">
        <Heading>Unknown place</Heading>
      </Flex>
      <Callout.Root color="yellow">
        <Callout.Icon>
          <Icon path={mdiListStatus} size={1} />
        </Callout.Icon>
        <Callout.Text>
          <Flex direction="column" gap="2">
            <Text>1. You've got a typo in the URL.</Text>
            <Text>2. Or this place became non-existent.</Text>
            <Text>3. Or it didn't exist in the first place.</Text>
          </Flex>
        </Callout.Text>
      </Callout.Root>
    </Box>
  );
}

export const ssr: SsrPage = {
  meta() {
    return useSsrPageMeta({ title: 'Page Not Found', description: 'The requested page does not exist on tangent.cash.', robots: 'noindex,nofollow', notFound: true, canonical: null });
  }
};
