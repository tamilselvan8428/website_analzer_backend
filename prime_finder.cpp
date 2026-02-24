#include <iostream>
#include <vector>
#include <cmath>
#include <algorithm>

/**
 * Prime Number Finder
 * A robust and efficient C++ program to check if numbers are prime
 * Uses optimized trial division algorithm
 */

// Function to check if a number is prime
bool isPrime(int n) {
    // Handle edge cases
    if (n <= 1) {
        return n == 1; // 1 is prime, 0 and negative numbers are not
    }
    
    // Check for even numbers (optimization)
    if (n % 2 == 0) {
        return false;
    }
    
    // Check for divisibility up to sqrt(n)
    // Only need to check odd divisors
    int limit = static_cast<int>(std::sqrt(n));
    
    for (int i = 3; i <= limit; i += 2) {
        if (n % i == 0) {
            return false;
        }
    }
    
    return true;
}

// Function to find all primes up to a limit
std::vector<int> findPrimesUpTo(int limit) {
    std::vector<int> primes;
    
    if (limit >= 2) {
        primes.push_back(2); // 2 is the first prime
    }
    
    for (int i = 3; i <= limit; i += 2) {
        if (isPrime(i)) {
            primes.push_back(i);
        }
    }
    
    return primes;
}

// Function to find prime factors of a number
std::vector<int> getPrimeFactors(int n) {
    std::vector<int> factors;
    
    // Handle 1 separately
    if (n == 1) {
        factors.push_back(1);
        return factors;
    }
    
    // Find all factors
    for (int i = 2; i <= n / 2; ++i) {
        if (n % i == 0) {
            factors.push_back(i);
            if (i != n / i) { // Avoid duplicate for perfect squares
                factors.push_back(n / i);
            }
        }
    }
    
    // Sort factors for better presentation
    std::sort(factors.begin(), factors.end());
    
    return factors;
}

// Function to check if a number is a perfect square
bool isPerfectSquare(int n) {
    int root = static_cast<int>(std::sqrt(n));
    return root * root == n;
}

// Function to get the next prime after a given number
int getNextPrime(int n) {
    for (int i = n + 1; ; ++i) {
        if (isPrime(i)) {
            return i;
        }
    }
    return n + 1; // Fallback
}

int main() {
    std::cout << "=== Prime Number Finder ===" << std::endl;
    std::cout << "A robust C++ program for prime number analysis" << std::endl;
    std::cout << std::endl;
    
    char choice;
    int number;
    
    do {
        std::cout << "\n--- Menu ---" << std::endl;
        std::cout << "1. Check if a number is prime" << std::endl;
        std::cout << "2. Find all primes up to N" << std::endl;
        std::cout << "3. Get prime factors of a number" << std::endl;
        std::cout << "4. Find next prime after N" << std::endl;
        std::cout << "5. Check if number is perfect square" << std::endl;
        std::cout << "6. Exit" << std::endl;
        std::cout << "Enter your choice (1-6): ";
        
        std::cin >> choice;
        
        switch (choice) {
            case '1':
                std::cout << "\nEnter a number to check if prime: ";
                std::cin >> number;
                
                if (std::cin.fail()) {
                    std::cout << "Invalid input!" << std::endl;
                    std::cin.clear();
                    std::cin.ignore(10000, '\n');
                    break;
                }
                
                if (isPrime(number)) {
                    std::cout << number << " is a PRIME number! 🎉" << std::endl;
                } else {
                    std::cout << number << " is NOT a prime number." << std::endl;
                    
                    // Show smallest factor
                    std::vector<int> factors = getPrimeFactors(number);
                    if (!factors.empty()) {
                        std::cout << "Smallest factor (other than 1): " << factors[0] << std::endl;
                    }
                }
                break;
                
            case '2':
                int limit;
                std::cout << "Find all primes up to: ";
                std::cin >> limit;
                
                if (std::cin.fail() || limit < 2) {
                    std::cout << "Invalid input!" << std::endl;
                    std::cin.clear();
                    std::cin.ignore(10000, '\n');
                    break;
                }
                
                {
                    std::vector<int> primes = findPrimesUpTo(limit);
                    std::cout << "\nPrimes up to " << limit << ":" << std::endl;
                    for (int prime : primes) {
                        std::cout << prime << " ";
                    }
                    std::cout << "\nTotal primes found: " << primes.size() << std::endl;
                }
                break;
                
            case '3':
                std::cout << "Enter a number to factorize: ";
                std::cin >> number;
                
                if (std::cin.fail() || number < 2) {
                    std::cout << "Invalid input!" << std::endl;
                    std::cin.clear();
                    std::cin.ignore(10000, '\n');
                    break;
                }
                
                {
                    std::vector<int> factors = getPrimeFactors(number);
                    std::cout << "\nPrime factors of " << number << ":" << std::endl;
                    for (int factor : factors) {
                        std::cout << factor << " ";
                    }
                    std::cout << "\nNumber of factors: " << factors.size() << std::endl;
                    
                    if (factors.size() == 2) {
                        std::cout << number << " is the product of two primes: " 
                                  << factors[0] << " × " << factors[1] << std::endl;
                    } else if (factors.size() > 2) {
                        std::cout << number << " has multiple prime factors" << std::endl;
                    }
                }
                break;
                
            case '4':
                std::cout << "Enter a number: ";
                std::cin >> number;
                
                if (std::cin.fail()) {
                    std::cout << "Invalid input!" << std::endl;
                    std::cin.clear();
                    std::cin.ignore(10000, '\n');
                    break;
                }
                
                {
                    int nextPrime = getNextPrime(number);
                    std::cout << "\nNext prime after " << number << " is: " << nextPrime << std::endl;
                }
                break;
                
            case '5':
                std::cout << "Enter a number to check if perfect square: ";
                std::cin >> number;
                
                if (std::cin.fail() || number < 1) {
                    std::cout << "Invalid input!" << std::endl;
                    std::cin.clear();
                    std::cin.ignore(10000, '\n');
                    break;
                }
                
                if (isPerfectSquare(number)) {
                    int root = static_cast<int>(std::sqrt(number));
                    std::cout << number << " is a PERFECT SQUARE (" << root << "²)" << std::endl;
                } else {
                    std::cout << number << " is NOT a perfect square." << std::endl;
                }
                break;
                
            case '6':
                std::cout << "Exiting program. Goodbye! 👋" << std::endl;
                return 0;
                
            default:
                std::cout << "Invalid choice! Please enter 1-6." << std::endl;
                break;
        }
        
    } while (choice != '6');
    
    return 0;
}
