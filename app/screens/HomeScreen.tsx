import { AccessBanner } from "@/components/AccessBanner";
import { BudgetService } from "@/services/BudgetService";
import { Cart, CartsStorage } from "@/utils/carts-storage";
import { ComparisonsStorage } from "@/utils/comparisons-storage";
import { getFeatureInfo } from "@/utils/features-info";
import { getSupermarketLogo } from "@/utils/supermarkets";
import Ionicons from '@expo/vector-icons/Ionicons';
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Image } from "expo-image";
import { useFocusEffect, useRouter } from "expo-router";
import { requireEditAccess } from "@/utils/paywall";
import React, { useCallback, useRef, useState } from "react";
import {
  Alert,
  Animated,
  FlatList,
  ImageBackground,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

export default function HomeScreen() {
  const router = useRouter();
  const [carts, setCarts] = useState<Cart[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedFeature, setSelectedFeature] = useState<string | null>(null);
  const [fabsVisible, setFabsVisible] = useState(true);
  const fabsAnimation = useRef(new Animated.Value(1)).current;

  const isVisibleFab = async () => await AsyncStorage.getItem("fabsVisible");

  useFocusEffect(
    useCallback(() => {
      isVisibleFab().then((value) => {
        const visible = value !== "0"; // null (1.º uso) → true; '0' → false; '1' → true
        setFabsVisible(visible);
        fabsAnimation.setValue(visible ? 1 : 0); // sincroniza animação sem animar
      });
      loadCarts();
      checkBudgetAlert();
    }, []),
  );

  const loadCarts = async () => {
    try {
      const storedCarts = await CartsStorage.getAllCarts();
      // Ordenar por data mais recente
      const sortedCarts = storedCarts.sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
      );
      setCarts(sortedCarts);
    } catch (error) {
      console.error("Erro ao carregar carrinhos:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const checkBudgetAlert = async () => {
    const alert = await BudgetService.shouldShowAlert();
    if (alert?.show) {
      Alert.alert("Orçamento Mensal", alert.message, [
        { text: "OK", style: "default" },
        {
          text: "Ver Orçamento",
          onPress: () => router.push("/screens/BudgetScreen"),
        },
      ]);
    }
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadCarts();
    setRefreshing(false);
  }, []);

  const handleCreateNewCart = async () => {
    if (!(await requireEditAccess())) return;
    router.push("/screens/CartScreen");
  };

  const handleOpenCart = (cartId: string) => {
    router.push(`/screens/CartScreen?id=${cartId}`);
  };

  const handleDeleteCart = (cartId: string, supermarketName: string) => {
    Alert.alert(
      "Eliminar carrinho",
      `Tens certeza que desejas eliminar o carrinho "${supermarketName}" e todos os produtos dentro dele?\n\nO histórico de comparação também será eliminado.`,
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: async () => {
            try {
              // Eliminar o carrinho
              await CartsStorage.deleteCart(cartId);
              // Eliminar o histórico de comparação associado
              await ComparisonsStorage.deleteComparison(cartId);
              await loadCarts();
            } catch (error) {
              console.error("Erro ao eliminar carrinho:", error);
              Alert.alert("Erro", "Não foi possível eliminar o carrinho.");
            }
          },
        },
      ],
    );
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    const day = date.getDate().toString().padStart(2, "0");
    const month = (date.getMonth() + 1).toString().padStart(2, "0");
    const year = date.getFullYear();
    return `${day}/${month}/${year}`;
  };

  const formatCurrency = (amount: number) => {
    return `${amount.toLocaleString("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Kz`;
  };

  const toggleFabs = async () => {
    const newVisible = !fabsVisible;

    Animated.spring(fabsAnimation, {
      toValue: newVisible ? 1 : 0,
      useNativeDriver: true,
      friction: 8,
      tension: 40,
    }).start();

    await AsyncStorage.setItem("fabsVisible", newVisible ? "1" : "0");
    setFabsVisible(newVisible);
  };

  const renderCartItem = ({ item }: { item: Cart }) => (
    <Pressable
      style={({ pressed }) => [
        styles.cartItem,
        pressed && styles.cartItemPressed,
      ]}
      onPress={() => handleOpenCart(item.id)}
      onLongPress={() => handleDeleteCart(item.id, item.supermarket)}
    >
      <View style={styles.cartContent}>
        <Image
          source={getSupermarketLogo(item.supermarket)}
          style={styles.supermarketLogo}
          contentFit="contain"
        />
        <View style={styles.cartInfo}>
          <View style={styles.cartHeader}>
            <Text style={styles.supermarketName}>{item.supermarket}</Text>
            <Text style={styles.cartDate}>{formatDate(item.date)}</Text>
          </View>
          <View style={styles.cartFooter}>
            <Text style={styles.itemCount}>
              {item.items.length} {item.items.length === 1 ? "item" : "itens"}
            </Text>
            <Text style={styles.cartTotal}>{formatCurrency(item.total)}</Text>
          </View>
        </View>
      </View>
    </Pressable>
  );

  const renderEmptyState = () => (
    <View style={styles.emptyState}>
      <Text style={styles.emptyIcon}>🛒</Text>
      <Text style={styles.emptyTitle}>Nenhum carrinho ainda</Text>
      <Text style={styles.emptyDescription}>
        Cria o teu primeiro carrinho e começa a conferir as tuas compras.
      </Text>
    </View>
  );

  return (
    <View style={styles.container}>
      {/* Header */}
      <ImageBackground
        source={require("@/assets/images/banner/confere-banner.webp")}
        style={[
          styles.header,
          {
            width: "100%",
            alignSelf: "center",
          },
        ]}
        resizeMode="cover"
      >
        <View style={styles.headerLeft}>
          <Text style={styles.headerTitle}>Confere</Text>
          <Text style={styles.headerSubtitle}>Os meus carrinhos</Text>
          <Text style={styles.headerHint}>
            Mantém pressionado para eliminar
          </Text>
        </View>
        <View style={styles.headerButtons}>
          <Pressable
            style={({ pressed }) => [
              styles.headerButton,
              pressed && styles.headerButtonPressed,
            ]}
            onPress={() => router.push("/screens/HistoryScreen")}
          >
            <Ionicons name="time-outline" size={24} color="#FFFFFF" />
          </Pressable>
          <Pressable
            style={({ pressed }) => [
              styles.headerButton,
              pressed && styles.headerButtonPressed,
            ]}
            onPress={() => router.push("/screens/StatisticsScreen")}
          >
            <Ionicons name="bar-chart" size={24} color="#FFFFFF" />
          </Pressable>
          <Pressable
            style={({ pressed }) => [
              styles.headerButton,
              pressed && styles.headerButtonPressed,
            ]}
            onPress={() => router.push("/screens/SettingsScreen")}
          >
            <Ionicons name="settings-outline" size={24} color="#FFFFFF" />
          </Pressable>
        </View>
      </ImageBackground>

      {/* Cart List */}
      <FlatList
        data={carts}
        renderItem={renderCartItem}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[
          styles.listContent,
          carts.length === 0 && styles.listContentEmpty,
        ]}
        ListEmptyComponent={renderEmptyState}
        ListHeaderComponent={<AccessBanner style={{ marginBottom: 12 }} />}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
        showsVerticalScrollIndicator={false}
      />

      {/* Floating Action Buttons */}
      <Animated.View
        style={[
          styles.fabContainer,
          { bottom: 380 },
          { opacity: fabsAnimation },
        ]}
      >
        <Pressable onPress={() => setSelectedFeature("contact")}>
          <Text style={styles.fabLabel}>Fala Connosco</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [
            styles.fabSeptenary,
            pressed && styles.fabPressed,
          ]}
          onPress={() => router.push("/screens/ContactScreen")}
        >
          <Ionicons name="chatbubbles" size={24} color="#FFFFFF" />
        </Pressable>
      </Animated.View>

      <Animated.View
        style={[
          styles.fabContainer,
          { bottom: 310 },
          { opacity: fabsAnimation },
        ]}
      >
        <Pressable onPress={() => setSelectedFeature("calculator")}>
          <Text style={styles.fabLabel}>Calculadora</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [
            styles.fabSenary,
            pressed && styles.fabPressed,
          ]}
          onPress={() => router.push("/screens/DiscountCalculatorScreen")}
        >
          <Ionicons name="calculator" size={24} color="#FFFFFF" />
        </Pressable>
      </Animated.View>

      <Animated.View
        style={[
          styles.fabContainer,
          { bottom: 240 },
          { opacity: fabsAnimation },
        ]}
      >
        <Pressable onPress={() => setSelectedFeature("budget")}>
          <Text style={styles.fabLabel}>Orçamento</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [
            styles.fabQuinary,
            pressed && styles.fabPressed,
          ]}
          onPress={() => router.push("/screens/BudgetScreen")}
        >
          <Ionicons name="wallet" size={24} color="#FFFFFF" />
        </Pressable>
      </Animated.View>

      <Animated.View
        style={[
          styles.fabContainer,
          { bottom: 170 },
          { opacity: fabsAnimation },
        ]}
      >
        <Pressable onPress={() => setSelectedFeature("favorites")}>
          <Text style={styles.fabLabel}>Favoritos</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [
            styles.fabQuaternary,
            pressed && styles.fabPressed,
          ]}
          onPress={() => router.push("/screens/FavoritesScreen")}
        >
          <Ionicons name="star" size={24} color="#FFFFFF" />
        </Pressable>
      </Animated.View>

      <Animated.View
        style={[
          styles.fabContainer,
          { bottom: 100 },
          { opacity: fabsAnimation },
        ]}
      >
        <Pressable onPress={() => setSelectedFeature("shopping-list")}>
          <Text style={styles.fabLabel}>Lista de Compras</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [
            styles.fabTertiary,
            pressed && styles.fabPressed,
          ]}
          onPress={() => router.push("/screens/ShoppingListScreen")}
        >
          <Ionicons name="list" size={24} color="#FFFFFF" />
        </Pressable>
      </Animated.View>

      <Animated.View
        style={[
          styles.fabContainer,
          { bottom: 30 },
          { opacity: fabsAnimation },
        ]}
      >
        <Pressable onPress={() => setSelectedFeature("comparison")}>
          <Text style={styles.fabLabel}>Comparação</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [
            styles.fabSecondary,
            pressed && styles.fabPressed,
          ]}
          onPress={() => router.push("/screens/PriceComparisonScreen")}
        >
          <Ionicons name="pricetags" size={24} color="#FFFFFF" />
        </Pressable>
      </Animated.View>

      {/* Toggle FABs Button */}
      <Pressable style={styles.fabToggle} onPress={toggleFabs}>
        <Ionicons
          name={fabsVisible ? "eye-off-outline" : "eye-outline"}
          size={24}
          color="#FFFFFF"
        />
      </Pressable>

      <Pressable
        style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}
        onPress={handleCreateNewCart}
      >
        <Text style={styles.fabIcon}>+</Text>
      </Pressable>

      {/* Modal de Informação de Features */}
      <Modal
        visible={selectedFeature !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedFeature(null)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setSelectedFeature(null)}
        >
          <Pressable
            style={styles.modalContent}
            onPress={(e) => e.stopPropagation()}
          >
            {selectedFeature &&
              (() => {
                const featureInfo = getFeatureInfo(selectedFeature);
                if (!featureInfo) return null;

                return (
                  <>
                    <View style={styles.modalHeader}>
                      <View style={styles.modalHeaderLeft}>
                        <Ionicons
                          name={featureInfo.icon as any}
                          size={32}
                          color="#2196F3"
                        />
                        <Text style={styles.modalTitle}>
                          {featureInfo.title}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => setSelectedFeature(null)}
                        style={styles.modalCloseButton}
                      >
                        <Ionicons name="close" size={28} color="#666666" />
                      </Pressable>
                    </View>

                    <ScrollView
                      style={styles.modalBody}
                      showsVerticalScrollIndicator={false}
                    >
                      <Text style={styles.modalDescription}>
                        {featureInfo.description}
                      </Text>

                      <View style={styles.modalSection}>
                        <View style={styles.modalSectionHeader}>
                          <Ionicons name="sparkles" size={20} color="#2196F3" />
                          <Text style={styles.modalSectionTitle}>
                            Benefícios
                          </Text>
                        </View>
                        {featureInfo.benefits.map((benefit, index) => (
                          <Text key={index} style={styles.modalListItem}>
                            {benefit}
                          </Text>
                        ))}
                      </View>

                      <View style={styles.modalSection}>
                        <View style={styles.modalSectionHeader}>
                          <Ionicons name="book" size={20} color="#2196F3" />
                          <Text style={styles.modalSectionTitle}>
                            Como Usar
                          </Text>
                        </View>
                        {featureInfo.howToUse.map((step, index) => (
                          <Text key={index} style={styles.modalListItem}>
                            {step}
                          </Text>
                        ))}
                      </View>
                    </ScrollView>

                    <Pressable
                      style={styles.modalActionButton}
                      onPress={() => setSelectedFeature(null)}
                    >
                      <Text style={styles.modalActionButtonText}>Entendi</Text>
                    </Pressable>
                  </>
                );
              })()}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F5F5F5",
  },
  header: {
    backgroundColor: "#2196F3",
    paddingTop: 60,
    paddingBottom: 30,
    paddingHorizontal: 20,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  headerTitle: {
    fontSize: 32,
    fontWeight: "bold",
    color: "#FFFFFF",
    marginBottom: 4,
    textShadowColor: "rgba(0, 0, 0, 0.8)",
    textShadowOffset: { width: 2, height: 2 },
    textShadowRadius: 4,
  },
  headerLeft: {
    flex: 1,
  },
  headerSubtitle: {
    fontSize: 16,
    color: "rgba(255, 255, 255, 0.9)",
    textShadowColor: "rgba(0, 0, 0, 0.7)",
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 3,
  },
  headerHint: {
    fontSize: 12,
    color: "rgba(255, 255, 255, 0.7)",
    marginTop: 4,
    fontStyle: "italic",
    textShadowColor: "rgba(0, 0, 0, 0.6)",
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  headerButtons: {
    flexDirection: "row",
    gap: 12,
  },
  headerButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "rgba(0, 0, 0, 0.3)",
    justifyContent: "center",
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.5,
    shadowRadius: 3,
    elevation: 4,
  },
  headerButtonPressed: {
    backgroundColor: "rgba(0, 0, 0, 0.45)",
  },
  listContent: {
    padding: 16,
  },
  listContentEmpty: {
    flex: 1,
    justifyContent: "center",
  },
  cartItem: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    marginBottom: 12,
    padding: 16,
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  cartContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  supermarketLogo: {
    width: 60,
    height: 60,
    borderRadius: 8,
    // backgroundColor: '#F5F5F5',
  },
  cartInfo: {
    flex: 1,
  },
  cartItemPressed: {
    opacity: 0.7,
    transform: [{ scale: 0.98 }],
  },
  cartHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  supermarketName: {
    fontSize: 18,
    fontWeight: "600",
    color: "#333333",
    flex: 1,
  },
  cartDate: {
    fontSize: 14,
    color: "#666666",
  },
  cartFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#F0F0F0",
  },
  itemCount: {
    fontSize: 14,
    color: "#666666",
  },
  cartTotal: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#2196F3",
  },
  emptyState: {
    alignItems: "center",
    paddingHorizontal: 40,
  },
  emptyIcon: {
    fontSize: 80,
    marginBottom: 20,
  },
  emptyTitle: {
    fontSize: 22,
    fontWeight: "bold",
    color: "#333333",
    marginBottom: 12,
    textAlign: "center",
  },
  emptyDescription: {
    fontSize: 16,
    color: "#666666",
    textAlign: "center",
    lineHeight: 24,
  },
  fab: {
    position: "absolute",
    bottom: 30,
    left: 20,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: "#2196F3",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  fabContainer: {
    position: "absolute",
    right: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  fabLabel: {
    backgroundColor: "rgba(0, 0, 0, 0.3)",
    color: "#FFFFFF",
    padding: 6,
    borderRadius: 6,
    fontSize: 12,
    fontWeight: "600",
  },
  fabSecondary: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#4CAF50",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  fabTertiary: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#FF9800",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  fabQuaternary: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#f7e016",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  fabQuinary: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#4CAF50",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  fabSenary: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#9C27B0",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  fabSeptenary: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#00BCD4",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  fabToggle: {
    position: "absolute",
    bottom: 100,
    left: 24,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#757575",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  fabPressed: {
    transform: [{ scale: 0.95 }],
  },
  fabIcon: {
    fontSize: 32,
    color: "#FFFFFF",
    fontWeight: "300",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modalContent: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    width: "100%",
    maxWidth: 500,
    maxHeight: "100%",
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: "#F0F0F0",
  },
  modalHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flex: 1,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#333333",
    flex: 1,
  },
  modalCloseButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#F5F5F5",
    justifyContent: "center",
    alignItems: "center",
  },
  modalBody: {
    padding: 20,
  },
  modalDescription: {
    fontSize: 16,
    lineHeight: 24,
    color: "#666666",
    marginBottom: 24,
  },
  modalSection: {
    marginBottom: 24,
  },
  modalSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
  },
  modalSectionTitle: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#333333",
  },
  modalListItem: {
    fontSize: 15,
    lineHeight: 14,
    color: "#666666",
    marginBottom: 8,
    paddingLeft: 8,
  },
  modalActionButton: {
    backgroundColor: "#2196F3",
    margin: 20,
    marginTop: 0,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: "center",
  },
  modalActionButtonText: {
    fontSize: 16,
    fontWeight: "600",
    color: "#FFFFFF",
  },
});
